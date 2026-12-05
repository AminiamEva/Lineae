// Join measurements by manifest ID and entry hash. Keep conflicting runs
// visible, including when a later retest produces a usable PDF.
import {readFileSync,writeFileSync} from 'node:fs';

const args=process.argv.slice(2);
const option=args.indexOf('--browser');
const browserFile=option<0?null:args.splice(option,2)[1];
const traceOption=args.indexOf('--host-trace');
const traceFile=traceOption<0?null:args.splice(traceOption,2)[1];
const retryOption=args.indexOf('--browser-retry');
const retryFile=retryOption<0?null:args.splice(retryOption,2)[1];
const [destination,editorFile,firstFile,...replays]=args;
if(!firstFile || (option>=0&&!browserFile) || (traceOption>=0&&!traceFile) || (retryOption>=0&&(!retryFile||!browserFile)))
  throw Error('Usage: node report_hybrid_audit.mjs report.tsv editor.jsonl frames.jsonl [replay.jsonl ...] [--browser browser.jsonl] [--browser-retry retries.jsonl] [--host-trace trace.jsonl]');
function rows(file){
  return readFileSync(file,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
}
const editor=rows(editorFile);
const cases=new Map(editor.map(row=>[row.id,{row,runs:[]}]));
if(traceFile){
  for(const trace of rows(traceFile)){
    const entry=cases.get(trace.id);
    if(!entry || entry.trace || trace.source_sha256!==entry.row.source_sha256)throw Error('Unexpected host trace: '+trace.id);
    entry.trace=trace;
  }
}
if(browserFile){
  for(const probe of rows(browserFile)){
    const entry=cases.get(probe.id);
    if(!entry || entry.browser || (entry.row.source_sha256 && entry.row.source_sha256!==probe.source_sha256))throw Error('Unexpected browser result: '+probe.id);
    entry.browser=probe;
  }
}
if(retryFile){
  for(const probe of rows(retryFile)){
    const entry=cases.get(probe.id);
    if(!entry?.browser || entry.retry || probe.source_sha256!==entry.browser.source_sha256 ||
        probe.surface_sha256!==entry.browser.surface_sha256)throw Error('Unmatched browser retry: '+probe.id);
    entry.retry=probe;
  }
}
for(const file of [firstFile,...replays]){
  const read=new Set();
  for(const run of rows(file)){
    const entry=cases.get(run.id);
    if(!entry||read.has(run.id))throw Error('Unknown or duplicate entry: '+run.id);
    read.add(run.id);
    if(entry.row.source_sha256 && run.source_sha256!==entry.row.source_sha256)throw Error('Source changed: '+run.id);
    entry.runs.push(run);
  }
}
const columns=['id','declared_engine','entry_sha256','editor','paragraph_edit','heading_edit','table_edit','browser','browser_open_mode','browser_target','browser_input','browser_saved_edit','browser_source_fallback','browser_open_ms',
  'browser_retry','browser_retry_open_ms','browser_error_kind','browser_bundle_sha256','browser_surface_sha256','native_source_ranges','mapped_prose_glyphs','mapped_formula_atoms','mapped_table_cells','native_range_errors',
  'reference_build','reference_pages','reference_sha_matches','first_native','last_native','different_run_outcomes','fallback_pdf_route',
  'page_count_matches','native_pages','exact_display_list_pages','display_list_scope','PDF_words','found_in_display_list','within_1bp',
  'max_media_difference_bp','compared_output_PDF_pages','pages_with_identical_PDF_word_boxes',
  'all_PDF_word_boxes_identical','PDF_pages_within_1bp','raster_pages_576px','identical_raster_pages',
  'pages_with_different_raster_dimensions','raster_pixels','pixels_differing_by_more_than_16_gray_levels',
  'fresh_two_pass_control','fresh_control_pages','fresh_word_boxes_identical','fresh_compared_raster_pages','fresh_identical_raster_pages',
  'fresh_latexmk_control','latexmk_pages','latexmk_word_boxes_identical','latexmk_compared_raster_pages','latexmk_identical_raster_pages',
  'latexmk_different_pixels_at_threshold_16','bibliography_stage','original_latexmk_exit','original_latexmk_pages','original_latexmk_diagnostic',
  'original_repeat_word_boxes_identical','original_repeat_raster_pages','original_repeat_identical_pages','original_repeat_changed_pixels',
  'traced_native_outcome','largest_traced_layout_bytes','trace_process_signal','diagnostics'];
const report=[columns];
const summary={};
for(const [id,{row,runs,browser,retry,trace}] of [...cases].sort(([a],[b])=>a.localeCompare(b))){
  if(!runs.length)throw Error('No native audit result: '+id);
  if(browserFile&&!browser)throw Error('No browser audit result: '+id);
  const initial=runs[0],last=runs.findLast(r=>r.native);
  const compared=runs.findLast(r=>r.pdf_words!==undefined)??{};
  // A cropped capture can have the right word boxes on the wrong sheet.
  // Only the clean export follows the application's PDF fallback for it.
  const output=row.cropped?runs.filter(r=>r.clean_pdf):runs;
  const pdf=output.findLast(r=>r.pdf_geometry_identical!==undefined)??{};
  const raster=output.findLast(r=>r.raster_pages!==undefined)??{};
  const direct=output.findLast(r=>r.direct_status!==undefined)??{};
  const converged=output.findLast(r=>r.converged_control_status!==undefined)??{};
  const layout=runs.findLast(r=>r.pages!==undefined)??{};
  const pageCountMatches=layout.page_count_matches ??
    (initial.reference_sha_matches && Number.isInteger(layout.pages) ? layout.pages===initial.reference_pages : undefined);
  const bibliography=runs.findLast(r=>r.bibliography_stage || r.compiled_application_input);
  const originalControl=runs.findLast(r=>r.original_control_exit!==undefined||r.original_diagnostic==='independent_timeout');
  const repeat=runs.findLast(r=>r.original_repeat_raster_pages!==undefined);
  const outcomes=[...new Set(runs.map(r=>r.native).filter(Boolean))];
  const diagnostic=[...new Set(runs.flatMap(r=>[r.diagnostic,r.original_diagnostic,r.control_error,
    r.reference_geometry_error,r.pdf_geometry_error,r.raster_error].filter(Boolean)))].join(' / ');
  summary[last.native]=(summary[last.native]??0)+1;
  report.push([id,initial.declared_engine,row.source_sha256,row.editor,row.edits?.paragraph,row.edits?.heading,row.edits?.table,
    browser?.browser,browser?.open_mode,browser?.target,browser?.edit,browser?.saved_edit,browser?.source_fallback,browser?.open_ms,
    retry?.browser,retry?.open_ms,browser?.error_kind,browser?.bundle_sha256,browser?.surface_sha256,
    row.targets?.state,row.targets?.glyphs,row.targets?.atoms,row.targets?.cells,row.targets?.invalid,
    initial.reference_build,initial.reference_pages,initial.reference_sha_matches,initial.native,last.native,
    outcomes.length>1?outcomes.join(' / '):'',row.cropped||last.native==='pdf_fallback'&&last.clean_pdf?'clean_pdf':'registered_or_clean',pageCountMatches,layout.pages,layout.exact_pages,
    compared.display_list_scope??(compared.pdf_words!==undefined?'historical (scope unrecorded)':''),compared.pdf_words,compared.matched_words,compared.words_within_1bp,compared.max_media_error_bp,
    pdf.native_pdf_pages,pdf.pdf_geometry_identical_pages,pdf.pdf_geometry_identical,pdf.pdf_pages_within_1bp,
    raster.raster_pages,raster.raster_identical_pages,raster.raster_size_mismatch_pages,raster.raster_pixels,raster.raster_pixels_differing_by_16,
    direct.direct_status,direct.direct_pages,direct.direct_word_boxes_identical,direct.direct_raster_pages,direct.direct_raster_identical_pages,
    converged.converged_control_status,converged.converged_control_pages,converged.converged_control_word_boxes_identical,
    converged.converged_control_raster_pages,converged.converged_control_raster_identical_pages,
    converged.converged_control_raster_pixels_differing_by_16,
    bibliography?.bibliography_stage??(bibliography?.compiled_application_input?'application_input':undefined),originalControl?.original_control_exit,
    originalControl?.original_pdf_pages,originalControl?.original_diagnostic,
    repeat?.original_repeat_word_boxes_identical,repeat?.original_repeat_raster_pages,repeat?.original_repeat_identical_pages,repeat?.original_repeat_changed_pixels,
    trace?.native,trace?.largest_layout_bytes,trace?.engine_error_head?.match(/\bSIG[A-Z]+\b/)?.[0],diagnostic||'none recorded']);
}
writeFileSync(destination,report.map(fields=>fields.map(v=>String(v??'').replace(/[\t\r\n]/g,' ')).join('\t')).join('\n')+'\n');
console.log(JSON.stringify({entries:cases.size,finalNativeOutcomes:summary}));
