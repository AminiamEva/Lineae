import {sortedParagraphs} from '../latex/paragraph-wrappers.mjs';
import {packageContent} from '../latex/package-preview.mjs';
import {packageNodeView,inlinePackageView} from './editor/package-view.js';
import {handleStorageId} from './project/handle-storage.mjs';
import {portablePathKey,validateProjectText} from './project/paths.mjs';
import {joinDocument} from './editor/collaboration.mjs';
import {showSharedHistory} from './ui/shared-history.js';
import {showProjects,localFiles,sharedFiles} from './ui/shared-projects.js';
import {sharedCursors} from './ui/shared-cursors.js';
import {fileConflictKind,writeBrowserFile} from './editor/file-write.mjs';
import {nativeEditorRange,sourceOffsetAtEditorPosition} from './editor/native-text/editor-range.mjs';
import {canBeginProseFormula,projectMixedDocument,projectTextDocument} from './editor/native-text/projection.mjs';
import {tableCellRanges} from './editor/native-text/table-cells.mjs';
import {decodeProse} from './editor/native-text/prose-runs.mjs';
import {resizeGridColumns,tableStyleParts,writeTableStyle} from '../latex/table-styles.mjs';
import {nativeMathCommandNames,nativeOperatorBody,projectMath} from './editor/native-math/source.mjs';
import {nativeMathContext} from './editor/native-math/resolve.mjs';
import {amsClassName,bodyTitleFields,documentMetadata,literalTitleValue,writeDocumentMetadata,nativeTitleSource,writeNativeTitleField} from '../latex/document-metadata.mjs';
import {expandDateTimeMacros,normalizeClock,readDateTimeProfile,setDateTimeProfile} from '../latex/date-time.mjs';
import {isUnicodeLatex,resolvePackages,resolveTheoremDeclarations} from '../latex/packages.mjs';
import {referenceAt} from '../latex/reference-commands.mjs';
import {isBlock1dOpaqueEnvironment,literalEnvironmentClose,plainCommentParagraphs,sourceStructure} from '../latex/source-structure.mjs';
import {appendicesParagraphs} from '../latex/opaque-layout.mjs';
import {loadEnvironmentDefinitions,staticArgumentEnvironment,staticMacroCommands} from '../latex/environment-definitions.mjs';
import {createAcronymContext} from '../latex/acronyms.mjs';
import {createGlossaryContext, finalizeGlossaryLists} from '../latex/glossaries.mjs';
import {colorContext,bodyColorContext} from '../latex/colors.mjs';
import {savedBoxCommand} from '../latex/text-environments.mjs';
import {pictureNodeView} from './editor/picture-view.mjs';
import {insertTableSourceColumn,insertTableSourceRow,mergeTableSourceCells,mergeTableSourceRows,removeTableSourceColumn,removeTableSourceRow,replaceTableSourcePreamble,splitTableSourceCell,splitTableSourceRowspan} from '../latex/tabularx.mjs';
import {editTblrColumn,editTblrRow,mergeTblrCells,mergeTblrRows,splitTblrCell} from '../latex/tblr.mjs';
import {fitCellTikz,isCaptionOnlyFigure,rasterDrawingRanges,tikzDrawingRanges,tikzLooksCircuit} from '../latex/images.mjs';
import {headingAt,shortTitleInput} from '../latex/headings.mjs';
import {desktopEngineToggle,loadLegacyMath,nativeOnlyAcceptance,nativeWorkspaceRequested} from './editor/native-surface/acceptance-mode.mjs';
import {sameTable} from './editor/native-surface/document-session.mjs';
import {AppendixStart,MatterStart,LayoutCommand} from './editor/appendix.js';
import {Lipsum} from './editor/lipsum.js';
import {CounterDirective} from './editor/counter-directive.js';
import {projectLayoutPreamble,projectPageContext} from './project/page-context.mjs';
import {projectInputSource} from './project/input-support.mjs';
import {installProjectPresentation} from './project/presentation.js';
import {ProjectRegion} from './project/region-node.js';
import {canIndentList} from './project/list-policy.js';
import {createCompositionController} from './project/composition-controller.js';
import {applicationCommandActions} from './editor/application-commands.js';
import {captureRichSession,restoreRichSession,copyModeHistory,readModeHistory} from './project/rich-session.js';
import {applyCaptionConfiguration, renderCaptionPreview, setDocumentCaptionConfiguration} from './editor/caption-preview.js';
import {createFormulaField,installMathFieldStyle,mountDocumentFormulas} from './editor/math-field-style.js';
import {reconcileSourceDocument} from './editor/source-reconcile.mjs';
import {changePageLayout,mergePageLayout,layoutTransactionPreamble,PageLayoutHistory,textPatch} from './editor/page-layout-history.js';
import {indentationAttributes,setParagraphIndent,paragraphHasIndent} from './editor/paragraph-format.js';
import {installProjectNavigation} from './project/navigation.js';
import {ProjectWorkspaceState} from './project/workspace-state.mjs';
import {exitProjectHeading,replaceProjectSelection} from './project/editing.js';
import {ProjectDocumentSession} from './project/document-session.mjs';
import {splicePreamble} from './project/include-document.mjs';
import {installFloatingToolbar} from './ui/floating-toolbar.js';
import {applyControlVariants} from './ui/components.mjs';
import {installShortcutPriority} from './ui/shortcut-priority.mjs';
import {installNativeTexPreview} from './ui/native-tex-preview.mjs';
import {installDesktopFolio} from './ui/folio-desktop.mjs';
import {installFolioLinks} from './ui/folio-ribbon.mjs';
import {visualLineEnd,columnHit,rememberLineEnd} from './editor/visual-line-end.mjs';
import {installEnableCtex} from './ui/enable-ctex.mjs';
import {analyzeCtexSource,hasHanDocumentText,setCtexEnabled} from '../latex/ctex-source.mjs';
import {resolveChineseProfile} from '../latex/chinese-profile.mjs';
import {matchesRichFormula,richSlotPosition} from './editor/native-math/rich-slot.mjs';
import {richSourceMap} from './typesetting/rtex/rich-source-map.mjs';
import {defaultPaperFor,nativeAttachedSnapshot,nativeProjectSnapshot} from './typesetting/rtex/project-snapshot.mjs';
import {stagedRasterPath} from './typesetting/rtex/raster-assets.mjs';
import {installSettingsPanel} from './ui/settings-panel.js';
import { buildHomeRibbon } from './ui/home-ribbon.js';
import { activeStyleKey, documentClassFromSource, isChapteredDocument } from './ui/style-presets.mjs';
import { buildRibbonGroups } from './ui/ribbon-groups.js';
import { installCommandRibbons, installFileRibbon } from './ui/command-ribbon.js';
import {installHeaderFooterPanel} from './ui/header-footer-panel.js';
import {installDocumentStatus} from './ui/document-status.mjs';
import {rememberDocument,rememberProject,resolveRecentDocument,resolveRecentProject} from './ui/recent-documents.mjs';
import {documentBibliographies,embeddedBibFiles} from '../latex/inline-bibliography.mjs';
import {installBibliographyManager} from './ui/bibliography-manager.mjs';
import {installDefinitionsModule} from './ui/definitions-module.mjs';
import {installDocumentSetup} from './ui/document-setup-module.mjs';
import {installObjectManager} from './ui/object-manager.mjs';
import {installPackageManager} from './ui/package-manager.mjs';
import {installReferenceManager} from './ui/reference-manager.mjs';
import {installResourceManager} from './ui/resource-manager.mjs';
import {showMacroArguments} from './ui/macro-arguments.mjs';
import {commandArguments} from '../latex/command-signature.mjs';
import {columnBreakAt,isColumnBreakSource,readMulticolumnConfiguration,writeColumnLength} from '../latex/multicols.mjs';
import {installStartPage} from './ui/start-page.mjs';
import {BreakableWord,installWordWrapping} from './editor/breakable-word.js';
import {nativeParagraphIndex} from './editor/native-paragraph-index.js';
import { editorSourceBlocks, importEditorBlocks, ownedInlineRange, prepareSourceTransaction, sourceProjection, richSourceChanges, standaloneParagraphDraft, standaloneMathChanges, standaloneInlineInsertionSource, matchesParagraphGap } from './editor/source-sync.js';
import { installSourceToolbar } from './editor/source-toolbar.js';
import { createSourceWorkspace, createInlineSourceEditor } from './editor/source-workspace.js';
import { DEFAULT_DOCUMENT_SOURCE } from './editor/default-document.mjs';
import { indentLatex } from './editor/latex-indent.mjs';
import { installContextMenu } from './editor/context-menu.js';
import { footnoteParts, textCommands } from '../latex/inline.mjs';
import {createMetadataEditor,metadataPatch} from './editor/metadata-editor.js';
import { markerInput, listMarker } from '../latex/list-numbering.mjs';
import { closeHistory, isHistoryTransaction, redoDepth, redoNoScroll, undoDepth, undoNoScroll } from '@tiptap/pm/history';
import { StandaloneSourceHistory } from './editor/standalone-source-history.mjs';
import { NativeTransitionHistory } from './editor/native-transition-history.mjs';
import { exitCode } from '@tiptap/pm/commands';
import { mathFontStyles, applyMathFont } from './editor/math-formatting.js';
import { installFormatControls } from './editor/format-controls.js';
import { openColorPalette } from './ui/color-palette.js';
import { selectionTypography } from './editor/selection-typography.js';
import { createClipboard } from './editor/clipboard.js';
import { installFormatPainter } from './editor/format-painter.js';
import { decorateToolbar, applyToolbarDescriptions, icon } from './editor/icons.js';
import { PaperBehavior, columnBoundaries, setColumnRule } from './editor/paper-behavior.js';
import { MathNode, MathBlock, configureMathFences, focusInsertedOperator, focusMathKeyboard, insertFormula, isMathOperatorWithBody, mathEnvironment, mathPositionPath, mathOffsetAtPath, toggleDisplayStyle } from './editor/math-node.js';
import {loadXeAlphabetFonts} from '../latex/xe-alphabet-fonts.mjs';
import { MathGlue } from './editor/math-glue.js';
import { Ref, Label, Index, Acronym, AcronymList, Glossary, GlossaryList, Cite, Footnote, MarginNote, TableOfContents, ListOfFigures, ListOfTables, ListOfAlgorithms, refreshReferences, collectReferenceLabels, projectExternalLabels, installDocumentOutline, citationConfiguration } from './editor/references.js';
import { createCitationLibrary, openCitationPanel } from './editor/citation-library.js';
import { installProjectExplorer } from './project/explorer.js';
import {installProjectFileView} from './project/file-view.js';
import { applyCitationRenames, scanTexCitations } from '../bib/index.mjs';
import { chooseReference } from './editor/reference-index.js';
import { installTableMove } from './editor/table-move.js';
import { installTableResize } from './editor/table-resize.js';
import { installTableHoverAddRow } from './editor/table-hover.js';
import {openTableSizePicker} from './ui/table-size-picker.js';
import { deleteTableKeepingScroll } from './editor/table-utils.js';
import { createConfigStore } from './editor/config.mjs';
import { compileKeybindings, installKeybindings, shortcutContexts } from './editor/keybindings.mjs';
import defaultConfigYaml from '../config.yaml';
import { askText, confirmDialog, noticeDialog, promptDialog, saveChangesDialog } from './editor/dialog.js';
import { installDocumentFind } from './editor/find.js';
import { DocumentImage, Subfigures, macroSubfiguresView, chooseImageFile, availableImagePath, fittedImageAttributes, insertLocalImage, insertSubfigures, insertSubfigureImage, replaceLocalImage, startImageCrop, installImageDrop, editTikzVisual } from './editor/image-node.js';
import { installImagePanel } from './ui/image-panel.js';
import { installSubfigurePanel } from './ui/subfigure-panel.js';
import { MultiColumn, setColumnSelection, insertColumnBreak, splitColumnParagraph, deleteColumnBreak } from './editor/multi-column.js';
import { readGlobalColumns, writeGlobalColumns } from '../latex/columns.mjs';
import { readImageSpacing, writeImageSpacing, IMAGE_SPACING_DEFAULTS, imageWidthPattern, texLengthToPx } from '../latex/images.mjs';
import {
  clearProjectAssets,
  onAssetsChanged,
  projectAssets,
  readBibliographyMetadata,
  rememberAsset,
  resolveGraphicsAsset,
  resolveImageAsset,
  setProjectAssetPersister,
  setProjectAssets,
  writeBibliographyMetadata,
} from './editor/project-assets.js';
import { buildProjectZip, safeProjectPath } from './editor/project-zip.mjs';
import { documentResourceReferences, projectResourceReferences, readsProjectReferences } from './project/resource-references.mjs';
import {
  attachedPackagePaths, graphicsOutputDirectory, graphicsReferenceConfiguration, literalGraphicsReferences, referenceFilePath, resolveGraphicsReference,
} from './project/reference-paths.mjs';
import { scanDependencies } from './project/dependencies.mjs';
import { isTheoremKind, registerTheoremKinds, theoremKindTitle, theoremNames, setTheoremSource, setRestatableSource } from '../latex/theorem.mjs';
import { MultiSelection } from './editor/multi-selection.js';
import { installSpaceOverlay } from './editor/space-overlay.js';
import {resolveEngine} from './typesetting/engine-resolution.mjs';
import { getTypesettingProfile } from './typesetting/engine-profile.mjs';
import { installTypesetPagination } from './editor/typeset-pagination.js';
import { wrapMathWithDelimiters } from '../latex/delimiters.mjs';
import { readDelimiterPair } from './editor/delimiter-input.js';
import { serialize, importBlocks, parseTableFloat, setSerializationClass } from './editor/latex-codec.js';
import {TblrSource} from './editor/tblr-extension.js';
import {TabularxSource,syncTabularxWidths} from './editor/tabularx-extension.js';
import {NiceMatrixSource} from './editor/nicematrix-extension.js';
import {TabbingSource} from './editor/tabbing-extension.js';
import {codeListing} from '../latex/code-listing.mjs';
import {installCodeAssist} from './editor/code-assist.js';
import {isPairKey} from './editor/code-braces.js';
import {codeEdit,codeKey,installCodeInput} from './editor/code-editing.js';
import { setHeadingBase, setNamedFontSizes, listRawRange } from '../latex/blocks.mjs';
import { cssPoints, namedFontSizes } from '../latex/typeset-layout.mjs';
import { CommandManager, Editor, Node, Extension, Mark, mergeAttributes, wrappingInputRule } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import CodeBlock,{backtickInputRegex} from '@tiptap/extension-code-block';
import {codeHighlightPlugin,codeFenceLanguages} from './editor/code-highlight.js';
import Table, {createTable} from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { Plugin, Selection, NodeSelection, TextSelection } from '@tiptap/pm/state';
import {canSplit} from '@tiptap/pm/transform';
import { DOMParser as ProseMirrorParser, DOMSerializer, Fragment } from '@tiptap/pm/model';
import { CellSelection, TableMap, selectedRect, isInTable } from '@tiptap/pm/tables';
import {alignTableColumn,changeTableColumns,fitPageTableColumns,insertedColumnToken,paragraphColumnWidths,paragraphColumns,syncTableColumnWidths} from './editor/table-columns.mjs';
import {preserveReleasedCellSelection,prepareTabularSpan} from './editor/table-selection.mjs';
import {columnSpecs} from '../latex/table-spans.mjs';
import {parseColumnLayout,horizontalRule} from '../latex/tables.mjs';
import { parseDocument, replacePlainDocumentText } from '../latex/document.mjs';
import { eolAt } from '../latex/eol.mjs';
import { exportDocument,exportPreamble } from '../latex/packages.mjs';
import { formulaLabelOffsets, alignmentLabelRange, appendAlignmentPair, displayEnvironment, numberedMathRows } from '../latex/math-environments.mjs';
import { MARGIN_PRESETS, readPageSetup, writePageSetup, pageMetrics } from '../latex/geometry.mjs';
import { readPageFurniture, writePageFurniture } from '../latex/page-furniture.mjs';
import { mathSymbols } from '../latex/math-symbols.mjs';
import { createThemeController } from './ui/theme.mjs';
import { installTooltips } from './ui/tooltips.mjs';
import { installRovingFocus } from './ui/keyboard-nav.mjs';
import { installMacWindowShortcuts } from './ui/macos-window-shortcuts.mjs';
import {editPageFootnote} from './ui/page-footnote.mjs';
import {latexCompletion} from './ui/latex-completion.mjs';
import { getLanguage, localize, normalizeLanguage, setLanguage, t } from './ui/i18n.mjs';
import { TikzEditor } from './tikz/controllers/tikzEditor.js';
import { openTikzStudio, tikzPreambleAddition, tikzStagingFromPreamble } from './ui/tikz-studio.js';

await Promise.all([loadLegacyMath(), window.lineaeDesktop?.prepareTitlebar?.()]);
// Apply the same policy to transient command/dialog fields and editing hosts.
// MathLive's actual keyboard sink can be inside its shadow root.
const inputAttributes={autocorrect:'off',autocapitalize:'off',spellcheck:'false',writingsuggestions:'false'};
document.addEventListener('focus',event=>{
  const target=event.composedPath()[0];
  if(!target.matches?.('input,textarea,[contenteditable]:not([contenteditable="false"])'))return;
  for(const [name,value] of Object.entries(inputAttributes)){
    if(target.getAttribute(name)!==value)target.setAttribute(name,value);
  }
},true);
const citationLibrary = createCitationLibrary();
const projectCitationLibrary = createCitationLibrary();
let projectCitationInputs = [];
let projectCitationLookup = null;

const cssColor = value => {
  const rgb=/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(value??'');
  if(rgb)return '#'+[1,2,3].map(index=>Number(rgb[index]).toString(16).padStart(2,'0')).join('');
  return /^#[\da-f]{6}$/i.test(value??'')?value:null;
};
const cssSize = value => {
  const px=/^([\d.]+)px$/i.exec(value??'');
  return px?Math.round(Number(px[1])*.75)+'pt':(value||null);
};
// Latin Modern optical size picked by XeLaTeX for a requested size (<a-b> in eu1lmr.fd).
const opticalClass = value => {
  const pt=Number.parseFloat(value);
  if(!Number.isFinite(pt))return null;
  return pt<5.5?'5':pt<6.5?'6':pt<7.5?'7':pt<8.5?'8':pt<9.5?'9':pt<11?'10':pt<15?'12':'17';
};
// PM stores TeX points. Only the CSS boundary uses 72 points per inch.
const texPointSize=value=>/^\d+(?:\.\d+)?pt$/.test(value??'');
const TextStyle = Mark.create({
  name:'textStyle',
  addAttributes:()=>({
    color:{default:null,parseHTML:element=>cssColor(element.style.color)},
    colorName:{default:null,parseHTML:element=>element.dataset.colorName||null},
    backgroundColor:{default:null,parseHTML:element=>cssColor(element.style.backgroundColor)},
    backgroundColorName:{default:null,parseHTML:element=>element.dataset.backgroundColorName||null},
    backgroundColorCommand:{default:null,parseHTML:element=>element.dataset.backgroundColorCommand||null},
    backgroundColorDefinedName:{default:null,parseHTML:element=>element.dataset.backgroundColorDefinedName||null},
    fontFamily:{default:null,parseHTML:element=>element.style.fontFamily?.replace(/["']/g,'')||null},
    fontSize:{default:null,parseHTML:element=>texPointSize(element.dataset.texFontSize)?element.dataset.texFontSize:cssSize(element.style.fontSize)},
  }),
  parseHTML:()=>[{tag:'span[data-text-style]'}],
  renderHTML:({HTMLAttributes,mark})=>{
    const optical=opticalClass(mark.attrs.fontSize);
    const {colorName,backgroundColorName,backgroundColorCommand,backgroundColorDefinedName,...attributes}=HTMLAttributes;
    const size=attributes.fontSize;
    if(texPointSize(size))attributes.fontSize=cssPoints(parseFloat(size));
    return ['span',{
      ...(texPointSize(size)?{'data-tex-font-size':size}:{}),
      ...(optical?{'data-tex-size':optical}:{}),
      ...(colorName?{'data-color-name':colorName}:{}),
      ...(backgroundColorName?{'data-background-color-name':backgroundColorName}:{}),
      ...(backgroundColorCommand?{'data-background-color-command':backgroundColorCommand}:{}),
      ...(backgroundColorDefinedName?{'data-background-color-defined-name':backgroundColorDefinedName}:{}),
      'data-text-style':'',
      style:Object.entries(attributes).filter(([,v])=>v).map(([key,value])=>
        key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+':'+value).join(';'),
    },0];
  },
});
const LatexStyle = Mark.create({
  name:'latexStyle',inclusive:false,
  addAttributes:()=>({stack:{default:[]}}),
  parseHTML:()=>[{tag:'span[data-latex-style]',getAttrs:element=>{
    try {
      const stack=JSON.parse(element.dataset.latexStyle);
      return Array.isArray(stack)&&stack.every(item=>typeof item?.before==='string'&&typeof item.after==='string')?{stack}:false;
    } catch { return false; }
  }}],
  renderHTML:({mark})=>{
    const style=Object.assign({},...mark.attrs.stack);
    const ink=name=>/^#[\da-f]{6}$/i.test(style[name]??'')?style[name]:null;
    const css=[];
    if(texPointSize(style.fontSize))css.push('font-size:'+cssPoints(parseFloat(style.fontSize)));
    if(ink('color'))css.push('color:'+ink('color'));
    if(ink('backgroundColor'))css.push('background-color:'+ink('backgroundColor'),'padding:0.3em');
    if(ink('borderColor'))css.push('border:0.4pt solid '+ink('borderColor'));
    return ['span',{'data-latex-style':JSON.stringify(mark.attrs.stack),style:css.join(';')},0];
  },
});
const Underline = Mark.create({
  name:'underline',
  addAttributes:()=>({
    style:{default:'single',parseHTML:element=>element.dataset.underlineStyle??'single',
      renderHTML:({style})=>style&&style!=='single'?{'data-underline-style':style}:{}},
  }),
  parseHTML:()=>[{tag:'u'}],
  renderHTML:({mark,HTMLAttributes})=>['u',{
    ...HTMLAttributes,
    ...(mark.attrs.style&&mark.attrs.style!=='single'?{'data-underline-style':mark.attrs.style}:{}),
  },0],
});
const Superscript = Mark.create({
  name:'superscript',parseHTML:()=>[{tag:'sup'}],renderHTML:()=>['sup',0],
});
const Subscript = Mark.create({
  name:'subscript',parseHTML:()=>[{tag:'sub'}],renderHTML:()=>['sub',0],
});
const SmallCaps = Mark.create({
  name:'smallcaps',parseHTML:()=>[{tag:'span[data-smallcaps]'}],
  renderHTML:()=>['span',{'data-smallcaps':'',style:'font-variant:small-caps'},0],
});
const Boxed = Mark.create({
  name:'boxed',parseHTML:()=>[{tag:'span[data-boxed]'}],
  addAttributes:()=>({boxId:{default:null,parseHTML:element=>element.dataset.boxId??null}}),
  renderHTML:({mark})=>['span',{'data-boxed':'','data-box-id':mark.attrs.boxId,style:'border:1px solid currentColor;padding:0 .2em'},0],
});
const Circled = Mark.create({
  name:'circled',parseHTML:()=>[{tag:'span[data-circled]'}],
  renderHTML:()=>['span',{'data-circled':'',style:'display:inline-flex;align-items:center;justify-content:center;min-width:1.35em;height:1.35em;border:1px solid currentColor;border-radius:50%;line-height:1;padding:0 .12em'},0],
});
const PageBreak = Node.create({
  name:'pageBreak',
  group:'block',
  atom:true,
  selectable:true,
  addAttributes:()=>({sourceCommand:{default:null}}),
  parseHTML:()=>[{tag:'div[data-page-break]',getAttrs:element=>({sourceCommand:element.dataset.pageBreakSource??null})}],
  renderHTML:({node})=>['div',{'data-page-break':'',class:'page-break',
    ...(node.attrs.sourceCommand&&{'data-page-break-source':node.attrs.sourceCommand})}],
});
function withoutModShortcuts(extension) {
  return extension.extend({
    addKeyboardShortcuts() {
      return Object.fromEntries(Object.entries(this.parent()).filter(([key]) => !key.split('-').includes('Mod')));
    },
  });
}
const configurableExtensions = new Set([
  'bold', 'blockquote', 'bulletList', 'code', 'hardBreak', 'heading', 'history', 'italic',
  'orderedList', 'paragraph', 'strike',
]);
// Configure before extending. This StarterKit has no addOptions, so extending
// first loses codeBlock:false and installs a second set of Markdown fences.
const ConfigurableStarterKit = StarterKit.configure({codeBlock:false}).extend({
  addExtensions() {
    return this.parent().map(extension => {
      if (!configurableExtensions.has(extension.name)) return extension;
      const configured = withoutModShortcuts(extension);
      // Document shortcuts already own inline code. The Markdown rule can
      // match two earlier TeX opening quotes on a later, unrelated keystroke.
      if (extension.name==='code') return configured.extend({addInputRules:()=>[]});
      const ordered=extension.name==='orderedList';
      if (!ordered && extension.name!=='bulletList') return configured;
      // Ordinary tabular columns are in restricted horizontal mode.
      // A list marker there is literal text, including when typed via an input rule.
      const allowed=state=>!isInTable(state)||!/^[lcr| ]+$/.test(selectedRect(state).table.attrs.columns??'');
      const command=ordered?'toggleOrderedList':'toggleBulletList';
      return configured.extend({
        addCommands(){
          const parent=this.parent();
          return {...parent,[command]:(...args)=>props=>allowed(props.state)&&parent[command](...args)(props)};
        },
        addInputRules() {
          const rules=ordered?[wrappingInputRule({
            find: text => {
              const match=markerInput.exec(text);
              const data=match && listMarker(match);
              return data && {text:match[0],index:0,data};
            },
            type: this.type,
            getAttributes: match => match.data,
            joinPredicate: ({data}, node) => node.attrs.labelStyle===data.labelStyle && node.childCount+node.attrs.start===data.start,
          })]:this.parent();
          for(const rule of rules){
            const handler=rule.handler;
            rule.handler=props=>allowed(props.state)?handler(props):null;
          }
          return rules;
        },
      });
    });
  },
});
// Block 3D reuses the existing blockquote/environmentSource node. These
// attributes mark a verified source-backed box container; they do not add a
// second document model, an editor, or a box-specific command surface.
const BoxEnvironment = Extension.create({
  name: 'boxEnvironment',
  addGlobalAttributes() {
    return [{
      types: ['blockquote'],
      attributes: {
        boxContainer: {
          default: false,
          parseHTML: element => element.dataset.boxContainer === 'true',
          renderHTML: ({ boxContainer }) => boxContainer ? { 'data-box-container': 'true' } : {},
        },
        boxKind: {
          default: null,
          parseHTML: element => element.dataset.boxKind || null,
          renderHTML: ({ boxKind }) => boxKind ? { 'data-box-kind': boxKind } : {},
        },
        boxProvider: {
          default: null,
          parseHTML: element => element.dataset.boxProvider || null,
          renderHTML: ({ boxProvider }) => boxProvider ? { 'data-box-provider': boxProvider } : {},
        },
        boxWrapper: {
          default: null,
          parseHTML: element => element.dataset.boxWrapper || null,
          renderHTML: ({ boxWrapper }) => boxWrapper ? { 'data-box-wrapper': boxWrapper } : {},
        },
        boxOptionsRaw: {
          default: null,
          parseHTML: element => element.dataset.boxOptionsRaw ?? null,
          renderHTML: ({ boxOptionsRaw }) => boxOptionsRaw != null ? { 'data-box-options-raw': boxOptionsRaw } : {},
        },
        boxGeometry: {
          default: null,
          parseHTML: element => {
            try {
              const value = JSON.parse(element.dataset.boxGeometry ?? 'null');
              return value && typeof value === 'object' && value.verified === true ? value : null;
            } catch { return null; }
          },
          renderHTML: ({ boxGeometry }) => boxGeometry?.verified === true
            ? { 'data-box-geometry': JSON.stringify(boxGeometry) } : {},
        },
      },
    }];
  },
});
const LanguageCodeBlock = withoutModShortcuts(CodeBlock).extend({
  addInputRules() {
    // The third unmodified press creates the block immediately. Literal
    // TeX quotes must remain text when followed by a space or Enter.
    return this.parent().filter(rule=>rule.find!==backtickInputRegex);
  },
  addAttributes() {
    return {...this.parent(),
      listingSource:{default:null,rendered:false,parseHTML:()=>null},
      listingProfile:{default:null,rendered:false,parseHTML:()=>null},
      dialect:{default:null,rendered:false,parseHTML:()=>null},
      caption:{default:null,rendered:false,parseHTML:()=>null},
      shortCaption:{default:null,rendered:false,parseHTML:()=>null},
      label:{default:null,rendered:false,parseHTML:()=>null},
    };
  },
  addProseMirrorPlugins() {
    return [...this.parent(), codeHighlightPlugin()];
  },
  renderHTML({ node, HTMLAttributes }) {
    const language = node.attrs.language;
    const attributes = mergeAttributes(this.options.HTMLAttributes, HTMLAttributes);
    if (language) attributes['data-language'] = language;
    const listing = node.attrs.listingSource ? codeListing(node.attrs.listingSource) : null;
    const profile = node.attrs.listingProfile;
    if (profile?.kind === 'minted') {
      attributes['data-tex-listing'] = profile.provider.package;
      attributes['data-tex-listing-language'] = language;
      const layout = profile.layout;
      attributes['data-tex-listing-numbers'] = layout.numbers;
      attributes['data-tex-listing-frame'] = layout.frame;
      const style = 'tab-size:' + layout.tabsize + ';white-space:' + (layout.breaklines ? 'pre-wrap' : 'pre');
      attributes.style = attributes.style ? attributes.style + ';' + style : style;
    }
    if (profile?.kind === 'fancyvrb' || profile?.kind === 'verbatim' || listing?.profile?.kind === 'verbatim') {
      attributes['data-tex-literal'] = profile?.environment ?? profile?.literalType ??
        listing?.environment ?? (profile?.star || listing?.profile?.star ? 'verbatim*' : 'verbatim');
      attributes['data-tex-literal-box'] = profile?.kind ?? listing?.profile?.kind ?? 'verbatim';
      if (profile?.visibleSpaces ?? listing?.profile?.visibleSpaces) attributes['data-tex-visible-spaces'] = 'true';
    }
    if ((listing?.profile?.kind === 'lstlisting' || profile?.kind === 'lstlisting') && profile?.structured) {
      attributes['data-tex-listing'] = 'lstlisting';
      attributes['data-tex-literal-box'] = 'lstlisting';
      if (profile.language) attributes['data-tex-listing-language'] = profile.language;
      if (profile.dialect) attributes['data-tex-listing-dialect'] = profile.dialect;
      if (node.attrs.caption != null) attributes['data-tex-caption'] = node.attrs.caption;
      if (node.attrs.label != null) attributes['data-tex-listing-label'] = node.attrs.label;
      const layout = profile.layout ?? {};
      const texPt = value => (Number(value) * 72 / 72.27).toFixed(4) + 'pt';
      attributes['data-tex-listing-numbers'] = layout.numbers ?? 'none';
      attributes['data-tex-listing-stepnumber'] = String(layout.stepnumber ?? 1);
      attributes['data-tex-listing-firstnumber'] = String(layout.firstnumber ?? 1);
      attributes['data-tex-listing-frame'] = layout.frame ?? 'none';
      attributes['data-tex-listing-captionpos'] = layout.captionpos ?? 't';
      attributes['data-tex-listing-caption-position'] = layout.captionPosition ?? 'top';
      attributes['data-tex-listing-showspaces'] = String(Boolean(layout.showspaces));
      attributes['data-tex-listing-showtabs'] = String(Boolean(layout.showtabs));
      attributes['data-tex-listing-keepspaces'] = String(Boolean(layout.keepspaces));
      attributes['data-tex-listing-tabsize'] = String(layout.tabsize ?? 8);
      attributes['data-tex-listing-columns'] = layout.columns ?? 'fixed';
      attributes['data-tex-listing-column-position'] = layout.columnPosition ?? 'c';
      attributes['data-tex-listing-breaklines'] = String(Boolean(layout.breaklines));
      attributes['data-tex-listing-breakatwhitespace'] = String(Boolean(layout.breakatwhitespace));
      attributes['data-tex-listing-mathescape'] = String(Boolean(layout.mathescape));
      attributes['data-tex-listing-texcl'] = String(Boolean(layout.texcl));
      if (profile.diagnostics?.length)
        attributes['data-tex-listing-diagnostics'] = profile.diagnostics.map(item => item.code).join(' ');
      const css = profile.styles?.basic?.css;
      if (css) {
        const ns = layout.numberStyle ?? {};
        const nsFamily = ns.family === 'mono' ? '"Latin Modern Mono",monospace'
          : ns.family === 'sans' ? '"Latin Modern Sans",sans-serif'
          : '"Latin Modern Roman",serif';
        const nsFont = [
          ns.shape === 'italic' || ns.shape === 'slanted' ? 'italic' : 'normal',
          ns.weight === 'bold' ? '700' : '400',
          ns.css?.fontSize ?? css.fontSize,
          nsFamily,
        ].join(' ');
        const style = ['font-family:' + (css.cssFontFamily || css.fontFamily),
          'font-weight:' + css.fontWeight, 'font-style:' + css.fontStyle,
          'font-variant:' + css.fontVariant, 'font-size:' + css.fontSize,
          'line-height:' + css.lineHeight, 'color:' + css.color,
          'white-space:pre', 'background:transparent', 'padding:0', 'border-radius:0', 'margin:0',
          'margin-inline-start:' + texPt(layout.xleftmargin ?? 0),
          'margin-inline-end:' + texPt(layout.xrightmargin ?? 0),
          ...(layout.linewidth != null ? ['width:' + texPt(Math.max(0,
            layout.linewidth - (layout.xleftmargin ?? 0) - (layout.xrightmargin ?? 0)))] : []),
          '--tex-listing-frame-rule:' + texPt(layout.framerule ?? 0.4),
          '--tex-listing-frame-sep:' + texPt(layout.framesep ?? 3),
          '--tex-listing-rulesep:' + texPt(layout.rulesep ?? 2),
          '--tex-listing-numbersep:' + texPt(layout.numbersep ?? 10),
          '--tex-listing-background:' + (layout.backgroundColor ?? 'transparent'),
          '--tex-listing-number-color:' + (ns.color ?? '#000000'),
          '--tex-listing-number-size:' + (ns.css?.fontSize ?? css.fontSize),
          '--tex-listing-number-font:' + nsFont].join(';');
        attributes.style = attributes.style ? attributes.style + ';' + style : style;
      }
    }
    return ['pre', attributes,
      ['code', { class: language ? this.options.languageClassPrefix + language : null }, 0]];
  },
});
// A typed space is ordinary prose unless TeX would discard it at an edge
// or merge it with a neighboring space. Imported explicit commands retain their spelling.
const TypedSpace=Mark.create({
  name:'typedSpace',inclusive:false,
  parseHTML:()=>[{tag:'span[data-typed-space]'}],
  renderHTML:()=>['span',{'data-typed-space':''},0],
});
const TextCommand = Mark.create({
  name: 'textCommand',
  inclusive: false,
  addAttributes: () => ({ name: { default: null } }),
  parseHTML: () => [{ tag: 'span[data-text-command]', contentElement: element => element.querySelector('.tex-logo-source') ?? element, getAttrs: element => {
    const name = element.dataset.textCommand;
    return Object.hasOwn(textCommands, name) ? { name } : false;
  } }],
  renderHTML: ({ mark }) => ['span', { 'data-text-command': mark.attrs.name }, 0],
});
const DateCommand = Mark.create({
  name: 'dateCommand',
  inclusive: false,
  addAttributes: () => ({ source: { default: null } }),
  parseHTML: () => [{ tag: 'span[data-date-command]', getAttrs: element => {
    const source = element.dataset.dateCommand;
    return typeof source === 'string' && source ? { source } : false;
  } }],
  renderHTML: ({ mark }) => ['span', { 'data-date-command': mark.attrs.source }, 0],
});
function insertTextCommand(name) {
  editor.chain().focus().insertContent({ type: 'text', text: textCommands[name], marks: [{ type: 'textCommand', attrs: { name } }] }).run();
}
const TheoremBlock = Node.create({
  name:'theoremBlock',group:'block',content:'block+',defining:true,
  addAttributes:()=>({kind:{default:'theorem'},title:{default:null},begin:{default:null},end:{default:null},
    restatable:{default:null},restatableStar:{default:false},environmentSource:{default:null}}),
  parseHTML:()=>[{tag:'section[data-theorem]',getAttrs:element=>{
    const kind=element.dataset.theorem;
    return kind&&isTheoremKind(kind)?{kind,title:element.dataset.theoremTitle||null}:false;
  }}],
  renderHTML:({node})=>{
    const title=theoremKindTitle(node.attrs.kind);
    const heading=(title||node.attrs.title)?title+(node.attrs.title?' ('+node.attrs.title+')':'')+'.':'';
    return ['section',{'data-theorem':node.attrs.kind,'data-theorem-title':node.attrs.title??'',
      ...(heading?{'data-theorem-heading':heading}:{})},0];
  },
});
// A \macro replay from thmtools restatable: the theorem body lives once in its
// definition, so this block only shows the replayed head and the command.
const TheoremReplay = Node.create({
  name:'theoremReplay',group:'block',atom:true,selectable:true,
  addAttributes:()=>({macro:{default:null},star:{default:false},kind:{default:null}}),
  parseHTML:()=>[{tag:'div[data-theorem-replay]',getAttrs:element=>({macro:element.dataset.theoremReplay,
    star:element.hasAttribute('data-theorem-replay-star'),kind:element.dataset.theoremReplayKind||null})}],
  renderHTML:({node})=>{
    const command='\\'+(node.attrs.macro??'')+(node.attrs.star?'*':'');
    return ['div',{'data-theorem-replay':node.attrs.macro??'','data-theorem-replay-star':node.attrs.star?'':'',
      'data-theorem-replay-kind':node.attrs.kind??'','data-theorem-heading':'',contenteditable:'false','aria-label':command},
      ['span',{'data-theorem-replay-source':''},command]];
  },
});
let inlineBlockEditor;
const Raw = Node.create({
  name:'raw', group:'block', atom:true,
  addAttributes:()=>({source:{default:''},preview:{default:null,rendered:false},packagePreview:{default:null,rendered:false},figureDefinition:{default:false,rendered:false}}),
  addNodeView:()=>props=>{
    const picture=props.node.isInline?null:pictureNodeView(props);
    const {node,getPos}=props;
    const schema=node.type.schema;
    const projection=node.attrs.preview&&schema.nodeFromJSON(node.attrs.preview);
    const group=projection?.type.name==='subfigures'?macroSubfiguresView(props,projection,resolveRenderedGraphic):null;
    const packageView=!node.isInline&&!projection&&!nativeOnlyAcceptance()&&packageNodeView(props,()=>projectExplorer?.model);
    const dom=packageView?.dom??group?.dom??(projection
      ? DOMSerializer.fromSchema(schema).serializeNode(projection)
      : picture?.dom??DOMSerializer.renderSpec(document,node.type.spec.toDOM(node)).dom);
    if(node.attrs.figureDefinition)dom.hidden=true;
    // Clipboard HTML carries the literal command. Only the live editor
    // substitutes the human-readable preview of a known wrapper.
    if(node.isInline){
      dom.textContent=node.attrs.label;
      const spelling=node.attrs.source;
      const columnBreak=columnBreakAt(spelling);
      if(columnBreak?.end===spelling.length)dom.dataset.columnBreak=String(columnBreak.priority);
      if(/^\\verb(?:\*|[^A-Za-z])/.test(spelling))dom.dataset.literalCommand='verb';
      else if(/^\\(?:paragraph|subparagraph)(?![A-Za-z])/.test(spelling))dom.dataset.literalCommand='paragraph';
      const strut=/^\\rule\s*\{0(?:pt|bp|cm|mm|in)?\}\s*\{((?:\d+(?:\.\d*)?|\.\d+)(?:pt|bp|em|ex|cm|mm|in))\}$/.exec(spelling);
      if(strut){
        dom.dataset.literalCommand='strut';
        dom.style.setProperty('--tex-strut-height',strut[1].replace(/bp$/,'pt'));
      }
    }
    if(node.attrs.preview){
      dom.dataset.raw='';
      dom.dataset.rawSource=JSON.stringify(node.attrs.source);
      dom.contentEditable='false';
      dom.setAttribute('aria-readonly','true');
    }
    const proof=document.createElement('span');
    const source=document.createElement('span');
    if(node.isInline)source.dataset.rawInlineLabel='';
    // Preserve the direct children used by the existing specialized renderers.
    if(!projection)for(const child of [...dom.childNodes])if(child.nodeType===3){child.before(source);source.append(child);}
    if(node.isInline&&node.attrs.runs){
      const runs=Fragment.fromJSON(schema,node.attrs.runs);
      source.replaceChildren(DOMSerializer.fromSchema(schema).serializeFragment(runs));
    }
    const preview=node.isInline && node.attrs.mathPreview;
    if(preview && !nativeOnlyAcceptance()){
      const field=createFormulaField(props.editor);
      field.readOnly=true;
      field.tabIndex=-1;
      field.inert=true;
      field.value=preview;
      field.addEventListener('mount',()=>installMathFieldStyle(field,{matchLineHeight:true}));
      source.replaceChildren(field);
    }
    const disposeInline=node.isInline&&!preview&&!node.attrs.runs&&!nativeOnlyAcceptance()&&source.parentElement
      ?inlinePackageView(props,source,currentEnvironmentDefinitions,activeEngine,()=>projectExplorer?.model):null;
    proof.className='lua-atom-proof';
    proof.setAttribute('role','img');
    proof.setAttribute('aria-label',node.attrs.source);
    const edit=document.createElement('button');
    edit.type='button';edit.className='lua-atom-edit';edit.append(icon('ban'));
    edit.title=edit.ariaLabel=t('仅可编辑源码','Edit in source');
    const locate=()=>rawSourceBlockAt(getPos());
    let pane;
    function close() {
      if (!pane) return;
      pane.destroy();
      pane=null;
      inlineBlockEditor=null;
    }
    function expand() {
      if (pane) {pane.focus();return;}
      if (inlineBlockEditor && !inlineBlockEditor.apply()) return;
      const initial=locate();
      if (!initial) return refuseStandaloneWriteback(t('源码块已更改，请重新打开。','The source block changed. Reopen it.'));
      const original=initial.text.slice(initial.from,initial.to);
      const apply=()=>{
        if (!pane || pane.composing()) return false;
        const insert=pane.read();
        if (insert!==original) {
          const block=locate();
          if (!block || block.fileId!==initial.fileId || block.text.slice(block.from,block.to)!==original ||
              !replaceRawBlock(block,insert)) return refuseStandaloneWriteback(t('源码块已更改或格式无效，请检查内容。','The block changed or is invalid. Check its contents.'));
        }
        close();
        return true;
      };
      pane=createInlineSourceEditor(dom,original,{
        apply:()=>{if(apply())editor.view.focus();},
        cancel:()=>{close();editor.view.focus();},
        save:()=>saveDocument(),
      });
      inlineBlockEditor={apply};
    }
    const jump=async mode=>{
      if (!pane && inlineBlockEditor && !inlineBlockEditor.apply()) return;
      const block=locate();
      if (!block) return refuseStandaloneWriteback(t('源码块已更改，请重新打开。','The source block changed. Reopen it.'));
      if (pane) {
        const insert=pane.read();
        if (!inlineBlockEditor.apply()) return;
        block.text=block.text.slice(0,block.from)+insert+block.text.slice(block.to);
        block.to=block.from+insert.length;
      }
      await openNativeSourceBlock(block,mode);
    };
    const knownCall=()=>{
      const original=node.attrs.source.trim();
      const name=/^\\([A-Za-z]+)(?![A-Za-z@])/.exec(original)?.[1];
      if(!name)return null;
      const preamble=editor.state.doc.attrs.layoutPreamble??documentParts.start;
      const environment=/^\\begin\{([^{}]+)\}/.exec(original)?.[1];
      const command=environment?staticArgumentEnvironment(preamble,environment,currentEnvironmentDefinitions):
        (locate()?.options.macroCommands??staticMacroCommands(preamble,currentEnvironmentDefinitions)).get(name);
      const call=command&&commandArguments(original,command);
      return call?.slots.length?{source:original,command,call}:null;
    };
    const editArguments=(known=knownCall())=>{
      if(!known)return false;
      const block=locate();
      if(!block)return false;
      showMacroArguments({...known,block,commit:insert=>replaceRawBlock(block,insert)});
      return true;
    };
    const editablePreview=()=>packageView&&node.attrs.packagePreview.fields?.length&&
      (node.attrs.packagePreview.kind!=='conditional'||dom.dataset.packagePreview==='conditional');
    const editPackageContent=()=>{
      const block=locate();
      const known=block&&editablePreview()&&packageContent(block.text.slice(block.from,block.to),node.attrs.packagePreview,block.options);
      if(!known)return refuseStandaloneWriteback(t('源码块已更改，请重新打开。','The source block changed. Reopen it.'));
      showMacroArguments({...known,block,commit:insert=>replaceRawBlock(block,insert)});
    };
    dom.sourceBlockCommands=()=>dom.querySelector('[data-picture-editable]')?null:[
      ...(editablePreview()?[{id:'edit-package-content',icon:'code',labels:['编辑内容','Edit Contents'],run:editPackageContent}]:[]),
      ...(knownCall()?[{id:'edit-macro-arguments',icon:'code',labels:['编辑命令参数','Edit Command Arguments'],run:()=>editArguments()}]:[]),
      {id:'edit-block-inline',icon:'code',labels:['原地编辑源码','Edit source inline'],run:expand},
      {id:'open-block-source',icon:'code',labels:['在源码中打开','Open in Source'],run:()=>jump('source')},
      {id:'open-block-split',icon:'split',labels:['在分栏中打开','Open in Split'],run:()=>jump('split')},
    ];
    edit.onclick=()=>jump('source');
    dom.addEventListener('dblclick',event=>{
      if (event.target.closest('.inline-block-source,button') || dom.querySelector('[data-picture-editable]')) return;
      event.preventDefault();
      event.stopPropagation();
      // Preserve double-click source editing for package-owned Raw blocks.
      const known=knownCall();
      if((known?.command.kind==='environment'&&known.command.package)||!editArguments(known))expand();
    });
    if(!node.isInline || (!dom.dataset.literalCommand && !preview && !columnBreakAt(node.attrs.source)))dom.append(proof);
    dom.append(edit);
    return {dom,ignoreMutation:()=>true,destroy(){close();group?.destroy();packageView?.destroy?.();disposeInline?.();},
      stopEvent:event=>edit.contains(event.target)||Boolean(event.target.closest?.('.inline-block-source'))||Boolean(picture?.stopEvent?.(event))};
  },
  parseHTML:()=>[{tag:'pre[data-raw]',priority:1000,getAttrs:element=>{
    try {
      const source=JSON.parse(element.getAttribute('data-raw-source'));
      return {source:typeof source==='string'?source:element.textContent};
    } catch { return {source:element.textContent}; }
  }}],
  // HTML parsers normalize literal CRLF text; JSON in an attribute preserves it.
  renderHTML:({node})=>{
    const source=node.attrs.source;
    const float=parseTableFloat(source);
    const opening=/^\s*\\begin\{([^{}]+)\}/.exec(source);
    const name=opening?.[1];
    const block1d=isBlock1dOpaqueEnvironment(name);
    const opaque=block1d ||
      /^(?:abstract|titlepage|titlingpage|appendices|appendix|frontmatter|onecolabstract)$/.test(name);
    const boundary=block1d && literalEnvironmentClose(source,name,opening[0].length,true);
    const zeroCandidate=boundary && !boundary.unbounded && !source.slice(boundary.end).trim();
    const comment=source.includes('%') && source.split(/\r?\n/).every(line=>/^[ \t]*(?:%.*)?$/.test(line));
    const attrs={'data-raw':'','data-tex-raw-placeholder':'','data-raw-source':JSON.stringify(source),contenteditable:'false',
      ...(isColumnBreakSource(source)&&{'data-multicol-break':''}),
      ...(comment && {'data-raw-comment':''}),
      ...(zeroCandidate && {'data-raw-zero-candidate':name}),
      ...(float && {'data-table-float':float.environment,'data-table-placement':float.placement,
        'data-table-caption':float.caption,'data-table-label':float.label,'data-table-centered':String(float.centered)}),
    };
    if(name==='picture')return ['pre',{...attrs,'data-kernel-picture':''},
      ['span',{'data-picture-source':''},source],['span',{'data-picture-preview':'',role:'img','aria-label':'LaTeX picture'}]];
    if(savedBoxCommand(source))return ['pre',{...attrs,'data-kernel-savebox':''},
      ['span',{'data-savebox-source':''},source],['span',{'data-savebox-preview':''}]];
    if(!opaque)return ['pre',attrs,source];
    const included=zeroCandidate && !name.startsWith('filecontents') ? plainCommentParagraphs(source) : null;
    const appendix=name==='appendices'?appendicesParagraphs(source):null;
    return ['pre',attrs,['span',{'data-opaque-source':''},source],
      ['span',{'data-opaque-status':''},'Not rendered',
        ['span',{'data-opaque-unavailable':''},' · XeLaTeX layout unavailable']],
      ...(included?[['span',{'data-comment-preview':''},...included.map(text=>['span',{},text])]]:[]),
      ...(appendix?[['span',{'data-appendices-preview':''},...appendix.paragraphs.map(text=>['span',{},text])]]:[])];
  },
});
const RawInline = Raw.extend({
  name:'rawInline',inline:true,group:'inline',
  addAttributes:()=>({source:{default:''},label:{default:''},mathPreview:{default:null},runs:{default:null,rendered:false}}),
  parseHTML:()=>[],
  renderHTML:({node})=>['span',{'data-raw-inline':'',contenteditable:'false','aria-readonly':'true'},node.attrs.source],
  renderText:({node})=>node.attrs.source,
});
const DescriptionList = Node.create({
  name:'descriptionList', group:'block', content:'descriptionItem+',
  parseHTML:()=>[{tag:'dl'}],
  renderHTML:()=>['dl',0],
});
const DescriptionItem = Node.create({
  name:'descriptionItem', content:'paragraph+', defining:true,
  addAttributes:()=>({term:{default:''}}),
  parseHTML:()=>[{tag:'dd',getAttrs:dom=>({term:dom.dataset.term??''})}],
  renderHTML:({node})=>['dd',{'data-term':node.attrs.term},0],
});
function browserStorage() {
  try { return window.localStorage; } catch { return null; }
}
const platform = navigator.platform || navigator.userAgentData?.platform || '';
const isMac = window.lineaeDesktop?.isMac ?? /Mac|iPhone|iPad|iPod/i.test(platform);
const isWindows = /^win/i.test(platform);
document.documentElement.toggleAttribute('data-mac-controls',isMac);
// Text inputs match :focus-visible even on pointer focus or dialog autofocus.
document.addEventListener('keydown',event=>{
  if(event.key==='Tab' && !event.isComposing && !event.metaKey && !event.ctrlKey && !event.altKey)
    document.documentElement.setAttribute('data-tab-navigation','');
},true);
document.addEventListener('pointerdown',()=>document.documentElement.removeAttribute('data-tab-navigation'),true);
applyControlVariants(document.documentElement);
const config = createConfigStore(defaultConfigYaml, {
  storage: browserStorage(),
  isMac,
  defaultEngine: desktopEngineToggle() ? 'xelatex' : undefined,
  onError: error => console.warn(t('配置','Configuration'),error),
});
function configuredLanguage() {
  const value = config.value.interface.language;
  if (value !== 'auto') return normalizeLanguage(value);
  const tag = navigator.language?.toLowerCase() ?? '';
  if (!tag.startsWith('zh')) return 'en';
  return normalizeLanguage(tag);
}
setLanguage(configuredLanguage());
if(window.lineaeDesktop?.isMac && window.lineaeDesktop.setTheme){
  document.documentElement.addEventListener('lineae-theme-change',({detail})=>{
    window.lineaeDesktop.setTheme(detail.preference).catch(console.error);
  });
}
const theme=createThemeController({root:document.documentElement,storage:null,preference:config.value.interface.theme});
configureMathFences(config.value.editing.smartFences);
let editor;
// Insert into the live field so MathLive selects the first placeholder.
// Creating the node with the source already set leaves the caret at offset 0.
function insertLiveMath(field, latex, notify = true) {
  if (!field.isConnected) return;
  focusMathKeyboard(field);
  if(!/^\\(?:display|text|script|scriptscript)style\b/.test(latex))prepareInlineStyle(field);
  const name = /^\\([a-z]+)(?=$|\\mathord\{)/.exec(latex)?.[1];
  const operator = isMathOperatorWithBody(name);
  const start = field.selection.ranges[0]?.[0] ?? field.position;
  const source = operator && latex === '\\'+name ? latex+'\\mathord{\\placeholder{}}' : latex;
  field.executeCommand(['insert', source]);
  if (operator) focusInsertedOperator(field, start);
  if (latex === '\\text{x}') {
    const end = field.selection?.ranges?.[0]?.[1];
    if (end > 0) field.selection = {ranges:[[end-1,end]],direction:'none'};
  }
  if (notify) field.dispatchEvent(new Event('input', {bubbles:true}));
}
// Create the style group before MathLive enters a text/command slot.
// Re-parsing it afterwards would interpret the entire formula in that slot's mode.
function prepareInlineStyle(field){
  if(field.value || field.getAttribute('data-lineae-default-displaystyle')!=='')return;
  field.setAttribute('data-lineae-default-displaystyle','applied');
  field.setValue('\\displaystyle ',{silenceNotifications:true});
  field.position=1;
}
function mathInsertionBlocked(){
  const active=document.activeElement;
  if(!active||active===document.body)return false;
  return Boolean(active.closest?.('.document-caption-text,.document-caption-label,.table-caption-text,.metadata-editor')||
    active.matches?.('input,textarea,select')&&active.id!=='native-tex-input'||
    active.isContentEditable&&!active.closest?.('.ProseMirror'));
}
function insertMath(display = false, latex = '') {
  if(mathInsertionBlocked())return false;
  if(nativeTexPreview?.hasNativeTextFocus?.()){
    const template=latex.replaceAll('\\mathord{\\placeholder{}}','{}').replaceAll('\\placeholder{}','');
    return nativeTexPreview.startFormula(display,undefined,template);
  }
  if (display) {
    if (!latex) return insertFormula(editor, true, '');
    if (displayEnvironment(latex)) {
      return insertFormula(editor,true,latex,undefined,field=>field.executeCommand('moveToNextPlaceholder'));
    }
    return insertFormula(editor, true, '', undefined, field => insertLiveMath(field, latex));
  }
  return insertFormula(editor, false, '', undefined, field => {
    field.toggleAttribute('data-lineae-default-displaystyle', true);
    if (latex) insertLiveMath(field, latex);
  });
}
class PaperTableView extends Table.options.View {
  constructor(node,minWidth){super(node,minWidth);this.syncEnvironment(node);}
  update(node){
    if(!super.update(node))return false;
    this.syncEnvironment(node);
    return true;
  }
  ignoreMutation(mutation){
    // These are view-only pagination attributes on the wrapper. Rebuilding
    // its NodeView would discard scroll position and measured overflow.
    if(mutation.target.closest?.('.lineae-table-note'))return true;
    if(mutation.type==='attributes' && mutation.target===this.dom &&
       ['data-paper-overflow','data-native-live-block','title','style'].includes(mutation.attributeName))return true;
    // The threeparttable notes are a decorative, non-editable sibling of the
    // table body; their updates never belong to the editable document.
    if(this.dom.querySelector?.(':scope > .lineae-threeparttable-notes')?.contains(mutation.target)||
       mutation.target?.classList?.contains('lineae-threeparttable-notes'))return true;
    return super.ignoreMutation(mutation);
  }
  syncEnvironment(node){
    // TableView recalculates/clears its inline width on every node update.
    // Restore the source-declared width after that calculation, including
    // selection-only updates which do not emit an editor document update.
    syncTabularxWidths(this.table,node.attrs.tabu??node.attrs.tabularx??node.attrs.nicematrix??node.attrs.threeparttable??node.attrs.floatSource);
    this.table.toggleAttribute('data-nicematrix',Boolean(node.attrs.nicematrix));
    const longtable=node.attrs.longtable??(node.attrs.tabu?.long?node.attrs.tabu:null);
    this.table.toggleAttribute('data-longtable',Boolean(longtable));
    this.table.lineaeSections=node.attrs.longtable?.sections;
    this.table.lineaeLongtable=longtable;
    this.table.toggleAttribute('data-xtabular',Boolean(longtable?.xtab));
    this.table.toggleAttribute('data-tex-rule-rows',Boolean(longtable?.rules?.some(rule=>rule.thickness!==undefined||rule.pattern)));
    this.table.toggleAttribute('data-atomic-tabular',Boolean(node.attrs.atomicTabular));
    this.syncThreeparttable(node);
    this.syncFloatNote(node.attrs.floatSource?.note);
  }
  syncFloatNote(note){
    let preview=this.dom.querySelector(':scope > .lineae-table-note');
    if(!note){preview?.remove();return;}
    if(!preview){
      preview=document.createElement('div');
      preview.className='lineae-table-note';
      preview.contentEditable='false';
      this.dom.append(preview);
    }
    const signature=JSON.stringify(note);
    if(preview.dataset.note===signature)return;
    preview.dataset.note=signature;
    preview.dataset.size=note.size;
    preview.dataset.gap=note.gap??'';
    renderCaptionPreview(preview,note.text,{kind:'table'});
  }
  // threeparttable caption, body and notes are one measured box. The notes are
  // view-only: they are rebuilt from saved source metadata, never edited here.
  syncThreeparttable(node){
    const metadata=node.attrs.threeparttable;
    this.table.toggleAttribute('data-threeparttable',Boolean(metadata));
    this.table.toggleAttribute('data-threeparttable-standalone',Boolean(metadata&&!metadata.float));
    if(metadata)this.table.dataset.threeparttablePosition=metadata.position??'t';
    else delete this.table.dataset.threeparttablePosition;
    let notes=this.dom.querySelector(':scope > .lineae-threeparttable-notes');
    const source=metadata?.notes;
    if(!source){notes?.remove();this.tptObserver?.disconnect();return;}
    if(!notes){
      notes=document.createElement('div');
      notes.className='lineae-threeparttable-notes';
      notes.contentEditable='false';
      notes.setAttribute('aria-hidden','true');
      this.dom.append(notes);
    }
    const layout=source.layout??{};
    notes.dataset.threeparttableLayout=layout.para?'para':layout.flushleft?'flushleft':layout.online?'online':'normal';
    const signature=JSON.stringify([layout,source.items.map(item=>[item.label,item.text])]);
    if(notes.dataset.signature!==signature){
      notes.dataset.signature=signature;
      notes.replaceChildren(...source.items.map(item=>{
        const row=document.createElement('div');
        row.className='lineae-threeparttable-note';
        const marker=document.createElement('span');
        marker.className='lineae-threeparttable-marker';
        if(item.label!=null)marker.textContent=item.label;
        const text=document.createElement('span');
        text.className='lineae-threeparttable-note-text';
        renderCaptionPreview(text,item.text,{kind:'table'});
        row.append(marker,text);
        return row;
      }));
    }
    this.tptNotes=notes;
    if(!this.tptObserver&&typeof ResizeObserver!=='undefined'){
      this.tptObserver=new ResizeObserver(()=>this.alignThreeparttable());
    }
    this.tptObserver?.disconnect();
    this.tptObserver?.observe(this.table);
    this.tptObserver?.observe(notes);
    this.alignThreeparttable();
    requestAnimationFrame(()=>this.alignThreeparttable());
  }
  alignThreeparttable(){
    const notes=this.tptNotes;
    if(!notes?.isConnected||!this.table.isConnected)return;
    const editor=this.dom.closest('.ProseMirror');
    const rect=editor?.getBoundingClientRect();
    const zoom=rect&&editor.clientWidth?rect.width/editor.clientWidth:1;
    const tableRect=this.table.getBoundingClientRect();
    const width=tableRect.width/zoom;
    if(!(width>0))return;
    notes.style.width=width+'px';
    notes.style.maxWidth=width+'px';
    const caption=this.dom.previousElementSibling;
    if(caption?.classList?.contains('table-caption-widget')){
      // The body wrapper carries the paragraph indent; the caption is a block
      // sibling and must start at the same measured left edge.
      const offset=rect?(tableRect.left-rect.left)/zoom:0;
      caption.style.marginInlineStart=offset+'px';
      caption.style.width=width+'px';
      caption.style.maxWidth=width+'px';
    }
  }
}
const defaultTableStretch=1;
// Tables created before the default changed used a 1.5 strut.
function hasDefaultTableStretch(attrs){
  return (attrs.arrayStretch??1)===defaultTableStretch||attrs.arrayStretch===1.5;
}
function isDefaultGrid(attrs){
  return hasDefaultTableStretch(attrs)&&(attrs.borderMode==='grid'||Boolean(paragraphColumnWidths(attrs.columns)));
}
function isEditorDefaultTable(attrs){
  return hasDefaultTableStretch(attrs)&&(attrs.borderMode==='grid'||attrs.booktabs||attrs.topRule&&attrs.bottomRule);
}
function tableColumnWidth(){
  const root=editor.view.dom,style=getComputedStyle(root);
  const width=parseFloat(style.getPropertyValue('--tex-column-width'))||root.clientWidth;
  const rect=selectedRect(editor.state);
  const wrapper=editor.view.nodeDOM(rect.tableStart-1);
  const bare=wrapper?.querySelector?.(':scope > table[data-atomic-tabular]:not([data-table-align],[data-float-environment],[data-longtable])');
  const indent=bare?parseFloat(getComputedStyle(wrapper).marginInlineStart):0;
  return indent>0&&indent<width?width-indent:width;
}
function sourceBackedTable(attrs){
  return Boolean(attrs?.tabularx||attrs?.tblr||attrs?.longtable);
}
function applyTableSource(props,tablePos,table,nextSource,row,column){
  const [parsed,...rest]=importBlocks(nextSource);
  if(rest.length||parsed?.type!=='table')return false;
  if(!props.dispatch)return true;
  const replacement=props.state.schema.nodeFromJSON(parsed);
  const tr=props.state.tr.replaceWith(tablePos,tablePos+table.nodeSize,replacement);
  const map=TableMap.get(replacement);
  const index=Math.min(row,map.height-1)*map.width+Math.min(column,map.width-1);
  const next=tablePos+1+map.map[index]+1;
  tr.setSelection(TextSelection.near(tr.doc.resolve(next)));
  props.dispatch(closeHistory(tr));
  return true;
}
function editSourceBackedTable(name,props){
  if(!isInTable(props.state))return false;
  const rect=selectedRect(props.state),table=rect.table,attrs=table.attrs;
  if(!sourceBackedTable(attrs))return undefined;
  const raw=serialize(table.toJSON()).trim();
  const redistribute=isDefaultGrid(attrs);
  // Source parsers omit slots occupied by a span. Resolve the actual
  // owner of each grid coordinate before requesting a local source edit.
  const owner=column=>{
    const pos=rect.map.map[rect.top*rect.map.width+column];
    const cell=table.resolve(pos);
    return [cell.index(0),cell.index(1)];
  };
  if(name==='deleteRow'||name==='deleteColumn'){
    const rows=name==='deleteRow';
    const first=rows?rect.top:rect.left;
    const last=props.state.selection instanceof CellSelection?(rows?rect.bottom:rect.right):first+1;
    let next=raw;
    for(let i=last-1;i>=first;i--){
      let edit;
      if(rows)edit=attrs.tblr?editTblrRow(next,i,true):removeTableSourceRow(next,i);
      else{
        const [r,c]=owner(i);
        edit=attrs.tblr?editTblrColumn(next,r,c,undefined,true):removeTableSourceColumn(next,r,c,redistribute);
      }
      if(!edit)return false;
      next=next.slice(0,edit.from)+edit.insert+next.slice(edit.to);
    }
    return applyTableSource(props,rect.tableStart-1,table,next,rect.top,rect.left);
  }
  let patch=null,row=rect.top,column=rect.left;
  if(name==='addRowAfter'){
    patch=attrs.tblr?editTblrRow(raw,rect.bottom-1,false):insertTableSourceRow(raw,rect.bottom-1);
    row=rect.bottom;
  }else if(name==='addRowBefore'){
    patch=attrs.tblr?editTblrRow(raw,rect.top,false):insertTableSourceRow(raw,rect.top-1);
  }else if(name==='addColumnAfter'){
    const [r,c]=owner(rect.right-1);
    patch=attrs.tblr?editTblrColumn(raw,r,c):insertTableSourceColumn(raw,r,c,undefined,redistribute);
    column=rect.right;
  }else if(name==='addColumnBefore'){
    const [r,c]=rect.left?owner(rect.left-1):[rect.top,-1];
    patch=attrs.tblr?editTblrColumn(raw,rect.top,rect.left):insertTableSourceColumn(raw,r,c,undefined,redistribute);
  }else return undefined;
  if(!patch)return false;
  if(name==='addRowAfter'&&props.tr.getMeta('lineae-table-tab'))column=0;
  return applyTableSource(props,rect.tableStart-1,table,raw.slice(0,patch.from)+patch.insert+raw.slice(patch.to),row,column);
}
function rewriteSourceBackedColumns(table,columns){
  if(!sourceBackedTable(table.attrs)||table.attrs.tblr||table.attrs.longtable)return null;
  const raw=serialize(table.toJSON()).trim();
  const patch=replaceTableSourcePreamble(raw,columns);
  if(!patch)return null;
  const next=raw.slice(0,patch.from)+patch.insert+raw.slice(patch.to);
  const [parsed,...rest]=importBlocks(next);
  return rest.length||parsed?.type!=='table'?null:parsed;
}
const HistoryTable = Table.extend({
  addKeyboardShortcuts(){
    const shortcuts=this.parent();
    return {...shortcuts,Tab:()=>{
      const {state,commands}=this.editor;
      if(!isInTable(state)||!sourceBackedTable(selectedRect(state).table.attrs))
        return shortcuts.Tab();
      if(commands.goToNextCell())return true;
      if(!this.editor.can().addRowAfter())return false;
      // A source-backed insertion already places the caret in the new
      // row. Tab should start it at column zero, unlike Insert Row Below.
      return this.editor.chain().setMeta('lineae-table-tab',true).addRowAfter().run();
    }};
  },
  // Retain the table wrapper without installing the HTML-only column dragger.
  addNodeView(){
    return ({node})=>new PaperTableView(node,this.options.cellMinWidth);
  },
  addProseMirrorPlugins() {
    return [...this.parent(),preserveReleasedCellSelection()];
  },
  addCommands() {
    const commands=this.parent();
    for (const name of ['insertTable','addColumnBefore','addColumnAfter','deleteColumn',
      'addRowBefore','addRowAfter','deleteRow','deleteTable','mergeCells','splitCell',
      'toggleHeaderRow','toggleHeaderColumn','toggleHeaderCell']) {
      const command=commands[name];
      commands[name]=(...args)=>props=>{
        if(name!=='deleteTable'&&name!=='insertTable'&&isInTable(props.state)&&selectedRect(props.state).table.attrs.nicematrix)
          return false;
        if(['addColumnBefore','addColumnAfter','deleteColumn','addRowBefore','addRowAfter','deleteRow'].includes(name)){
          const sourced=editSourceBackedTable(name,props);
          if(sourced!==undefined)return sourced;
        }
        let columns,rect;
        if(isInTable(props.state) && ['addColumnBefore','addColumnAfter','deleteColumn'].includes(name)) {
          rect=selectedRect(props.state);
          if(rect.table.attrs.columns && !rect.table.attrs.tabularx && !rect.table.attrs.longtable && !rect.table.attrs.tblr) {
            const from=name==='addColumnAfter'?rect.right:rect.left;
            const remove=name==='deleteColumn';
            const to=remove?rect.right:from;
            const attrs=rect.table.attrs;
            if(isDefaultGrid(attrs))columns=resizeGridColumns(attrs.columns,from,to)
              ??(paragraphColumnWidths(attrs.columns)&&paragraphColumns((()=>{
                const widths=paragraphColumnWidths(attrs.columns);
                if(from===to)widths.splice(from,0,widths[Math.max(0,from-1)]??widths[0]);
                else widths.splice(from,to-from);
                return widths;
              })(),{rules:attrs.columns.includes('|')}));
            if(!columns){
              const width=paragraphColumnWidths(attrs.columns)?.[rect.left];
              const insert=width?'p{'+width.toFixed(2)+'pt}':insertedColumnToken(attrs.columns,from);
              columns=changeTableColumns(attrs.columns,from,to,remove?'':insert);
            }
            if(columns===null)return false;
          }
        }
        const span=['mergeCells','splitCell'].includes(name);
        const finish=span&&props.dispatch&&isInTable(props.state)&&prepareTabularSpan(props.state,name);
        const changed=command(...args)(props);
        if(changed && props.dispatch && span){
          if(finish)finish(props.tr);
          props.tr.setMeta('lineae-table-structure',true);
        }
        if(changed && props.dispatch && columns) {
          const pos=props.tr.mapping.map(rect.tableStart-1,-1);
          if(props.tr.doc.nodeAt(pos)?.type.name==='table') {
            props.tr.setNodeAttribute(pos,'columns',columns);
            props.tr.setNodeAttribute(pos,'columnLayout',JSON.stringify(parseColumnLayout(columns,columnSpecs(columns))?.boundaries??[]));
            props.tr.setMeta('lineae-table-columns',true);
          }
        }
        if (changed && props.dispatch) closeHistory(props.tr);
        return changed;
      };
    }
    return commands;
  },
});
function insertDefaultTable(){return insertSizedTable(2,2);}
function chooseTableSize(event){
  openTableSizePicker(event,editor.view.dom,nativeTexPreview?.hasNativeTextFocus?.()?insertNativeTableFromProse:insertSizedTable);
}
function newTableAttributes(cols,attrs){
  if(attrs)return {borderMode:'grid',align:'center',...attrs};
  return {borderMode:null,align:'center',columns:'c'.repeat(cols),arrayStretch:defaultTableStretch,
    booktabs:true,trailingRules:['\\bottomrule'],verticalFirstRow:true};
}
function alignNewTableCells(tr,columns){
  const specs=columnSpecs(columns??'');
  if(!specs||!isInTable({selection:tr.selection,doc:tr.doc}))return false;
  const {table,tableStart}=selectedRect({selection:tr.selection,doc:tr.doc});
  let changed=false;
  table.forEach((row,rowOffset)=>{
    let column=0,pos=tableStart+rowOffset+1;
    row.forEach(cell=>{
      const align=specs[column]?.align;
      if(align&&cell.attrs.align!==align){
        tr.setNodeMarkup(pos,undefined,{...cell.attrs,align});
        changed=true;
      }
      column+=cell.attrs.colspan??1;
      pos+=cell.nodeSize;
    });
  });
  return changed;
}
function applyDefaultBooktabsRows(tr){
  if(!isInTable({selection:tr.selection,doc:tr.doc}))return;
  const {table,tableStart}=selectedRect({selection:tr.selection,doc:tr.doc});
  if(!table.attrs.booktabs)return;
  table.forEach((row,rowOffset,index)=>{
    const rules=index===0?['\\toprule']:index===1?['\\midrule']:[];
    if(JSON.stringify(row.attrs.rules??[])!==JSON.stringify(rules))
      tr.setNodeMarkup(tableStart+rowOffset,undefined,{...row.attrs,rules});
  });
}
function inferredTableRules(table){
  const attrs=table?.attrs??{};
  if(attrs.topRule||attrs.bottomRule||attrs.midRuleMode&&attrs.midRuleMode!=='none'||!attrs.booktabs)
    return {top:Boolean(attrs.topRule),bottom:Boolean(attrs.bottomRule),mid:attrs.midRuleMode??'none'};
  const rows=[];
  table.forEach(row=>rows.push(row.attrs.rules??[]));
  const has=(rules,name)=>(rules??[]).some(rule=>String(rule)==='\\'+name);
  const later=rows.slice(1);
  const midCount=later.filter(rules=>has(rules,'midrule')).length;
  return {
    top:has(rows[0],'toprule'),
    bottom:has(attrs.trailingRules,'bottomrule')||has(rows.at(-1),'bottomrule'),
    mid:midCount===0?'none':midCount===1&&has(rows[1],'midrule')?'first':'all',
  };
}
function openCreatedTableTab(){
  tableTabPinned=false;
  selectGroup('table');
}
function insertSizedTable(rows,cols,attrs) {
  if(nativeTexPreview?.hasNativeTextFocus?.())return insertNativeTableFromProse(rows,cols,attrs);
  const attributes=newTableAttributes(cols,attrs);
  const inserted=editor.chain().focus(undefined,{scrollIntoView:false})
    .insertTable({rows,cols,withHeaderRow:false})
    .updateAttributes('table',attributes)
    .command(({tr})=>{alignNewTableCells(tr,attributes.columns);applyDefaultBooktabsRows(tr);return true;})
    .run();
  if(inserted)openCreatedTableTab();
  return inserted;
}
function insertNativeTableFromProse(rows=2,cols=2,attrs){
  const table=createTable(editor.schema,rows,cols,false);
  const attributes=newTableAttributes(cols,attrs);
  const tableRows=[];
  table.forEach((row,offset,index)=>tableRows.push(attributes.booktabs?row.type.create({
    ...row.attrs,rules:index===0?['\\toprule']:index===1?['\\midrule']:[],
  },row.content):row));
  const grid=table.type.create({...table.attrs,...attributes},tableRows);
  const latex=serialize(grid.toJSON()).trimEnd();
  const [parsed]=importBlocks(latex);
  if(parsed?.type!=='table')return false;
  const block=editor.schema.nodeFromJSON(parsed);
  const inserted=insertNativeDocumentBlock(block,latex);
  if(inserted)openCreatedTableTab();
  return inserted;
}
function insertNativeDocumentBlock(block,latex,preambleLines){
  return canStartNativeText()?insertNativeInitialBlock(block,latex,preambleLines):insertNativeProseBlock(block,latex,preambleLines);
}
function nativeBracketDisplay(block,source){
  return block.type.name==='mathBlock'&&(!block.attrs.delimiter||block.attrs.delimiter==='\\[')&&
    source.startsWith('\\[')&&source.endsWith('\\]');
}
function nativeBlockSource(block,latex,eol){
  const source=latex.replaceAll('\n',eol);
  return nativeBracketDisplay(block,source)?'\\['+eol+source.slice(2,-2)+eol+'\\]':source;
}
function insertNativeInitialBlock(block,latex,preambleLines){
  const started=performance.now(),{state}=editor;
  const sourceBefore=source(),fragment=projectFileKind==='tex';
  const document=parseDocument(sourceBefore,{fragment});
  const from=document.start.length;
  const eol=eolAt(sourceBefore,from);
  const insert=nativeBlockSource(block,latex,eol)+(document.end?eol:'');
  let draft=sourceBefore.slice(0,from)+insert+sourceBefore.slice(from),change={from,to:from,insert};
  const dependency=nativePackagePatch(sourceBefore,latex,preambleLines);
  if(dependency===false)return false;
  if(dependency){
    draft=draft.slice(0,dependency.from)+dependency.insert+draft.slice(dependency.to);
    [change]=textPatch(sourceBefore,draft);
  }
  const pageBreak=block.type.name==='pageBreak';
  const position=pageBreak?state.doc.firstChild.nodeSize:0;
  const tr=state.tr.insert(position,pageBreak?[block,state.schema.nodes.paragraph.create()]:block);
  const table=block.type.name==='table';
  tr.setSelection(Selection.near(tr.doc.resolve(table?1:position+block.nodeSize),1));
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment});
  if(!projected||!dispatchNativeParagraphChange(state,tr,sourceBefore,draft,change,projected))return false;
  const project=projectExplorer?.model,path=project?.file(project.activeFileId).path;
  focusNativeBlockInsertion(block,draft,from+(dependency?.delta??0),path,fragment,false,started);
  return true;
}
function insertEquation() {
  if(mathInsertionBlocked())return false;
  if(nativeTexPreview?.hasNativeTextFocus?.())return nativeTexPreview.startFormula(true,'equation');
  insertFormula(editor, true, '', undefined, field => insertLiveMath(field, '\\placeholder{}'), { delimiter:'equation' });
}
function insertCases(){
  if(mathInsertionBlocked())return false;
  if(nativeParagraphFormattingActive()){
    const latex='\\begin{cases}&\\\\&\\end{cases}';
    const formula=newNativeMath(latex,true);
    return Boolean(formula&&insertNativeDocumentBlock(formula.node,formula.open+latex+formula.close));
  }
  return insertMath(true,'\\begin{cases}\\placeholder{} & \\placeholder{}\\\\ \\placeholder{} & \\placeholder{}\\end{cases}');
}
const matrixEnvironments = new Set(['matrix', 'pmatrix', 'bmatrix', 'Bmatrix', 'vmatrix', 'Vmatrix']);
function matrixSource(name, content = '\\placeholder{}') {
  const environment = matrixEnvironments.has(name) ? name : 'matrix';
  return `\\begin{${environment}}${content}\\end{${environment}}`;
}
function outdentCurrentLine(editor) {
  const { selection } = editor.state;
  const { $from } = selection;
  if (!$from.parent.isTextblock) return false;
  const width = 4;
  const text = $from.parent.textContent.slice(0, $from.parentOffset);
  const lineStart = text.lastIndexOf('\n') + 1;
  const line = text.slice(lineStart);
  let remove = 0;
  while (remove < width && line[remove] === ' ') remove++;
  if (!remove && line[0] === '\t') remove = 1;
  if (remove) {
    const from = $from.pos - line.length;
    editor.view.dispatch(editor.state.tr.delete(from, from + remove));
    return true;
  }
  if ($from.parent.type.name === 'paragraph' && (($from.parent.attrs.indentLevel ?? 0) > 0)) {
    editor.view.dispatch(closeHistory(editor.state.tr.setNodeMarkup($from.before(), undefined, {
      ...$from.parent.attrs, indentLevel:0, indent:true,
    })));
  }
  return true;
}
let backticks = null;
let nativeTexPreview,documentStatus,startPage,sharedDocument,sharing,desktopFolio;
let ctexControl=null;
function typedLigature(before) {
  const { ligatures } = config.value.editing;
  const word = /[a-zA-Z]+$/.exec(before)?.[0];
  if (!word) return;
  const patterns = Object.keys(ligatures).filter(key => ligatures[key]).sort((a,b) => b.length-a.length);
  if (!patterns.length) return;
  const replacement = word.replace(new RegExp(patterns.join('|'), 'g'), letters => ligatures[letters]);
  if (replacement !== word) return {word,replacement};
}
function replaceTypedLigatures(view, from, to, text, defaultTransaction) {
  if (!config.value.editing.autoReplaceLigatures || from !== to || !/^[\s.,;:!?)]$/u.test(text)) return false;
  const before = view.state.doc.resolve(from).nodeBefore;
  if (!before?.isText || before.marks.some(mark => ['code', 'textCommand'].includes(mark.type.name)) || editor.isActive('code')) return false;
  const change = typedLigature(before.text);
  if (!change || defaultTransaction().getMeta('composition')) return false;
  view.dispatch(closeHistory(view.state.tr.insertText(change.replacement + text, from - change.word.length, to)));
  return true;
}
function listItemDepthAt($pos) {
  for(let depth=$pos.depth;depth>0;depth--) if($pos.node(depth).type.name==='listItem') return depth;
  return 0;
}
function listItemLevelAt($pos) {
  let level=0;
  for(let depth=$pos.depth;depth>0;depth--) if($pos.node(depth).type.name==='listItem') level++;
  return level;
}
function indentListItem(editor) {
  if (!canIndentList(editor,listItemLevelAt)) return false;
  editor.view.focus();
  return editor.chain().command(({tr})=>{closeHistory(tr); return true;}).sinkListItem('listItem').run();
}
function selectedParagraph(selection) {
  const {$from,$to}=selection;
  return selection instanceof TextSelection && !selection.empty && $from.sameParent($to) &&
    $from.parent.type.name==='paragraph' && ['doc','projectRegion'].includes($from.node(-1).type.name) &&
    $from.parentOffset===0 && $to.parentOffset===$to.parent.content.size;
}
function wholeBlockSelection(selection) {
  if (selection.empty) return false;
  let blocks=0, whole=true;
  selection.$from.doc.nodesBetween(selection.from,selection.to,(node,position)=>{
    if (!node.isTextblock) return;
    blocks++;
    if (position+1<selection.from || position+node.nodeSize-1>selection.to) whole=false;
    return false;
  });
  return blocks>0 && whole;
}
function liftEmptyListParagraph(editor,indentLevel=0){
  editor.view.focus();
  // A command can return true even if a transaction filter refused it.
  // Build one transaction, so intermediate list shapes never reach TeX.
  return editor.commands.command(({tr,chain})=>{
    const start=tr.doc;
    while(listItemDepthAt(tr.selection.$from)){
      const previous=tr.doc;
      if(!chain().liftEmptyBlock().run()||tr.doc===previous)break;
    }
    if(tr.doc===start)return false;
    const {$from}=tr.selection;
    if(indentLevel && $from.parent.type.name==='paragraph')
      tr.setNodeMarkup($from.before(),undefined,{...$from.parent.attrs,indent:false,indentLevel});
    return true;
  });
}
function exitEmptyListItem(editor) {
  const { selection }=editor.state;
  if (!selection.empty) return false;
  const $from=selection.$from;
  if ($from.parent.type.name!=='paragraph' || $from.parent.content.size) return false;
  const itemDepth=listItemDepthAt($from);
  if (!itemDepth) return false;
  const item=$from.node(itemDepth);
  const hasNestedList=item.content.content.some(child=>['bulletList','orderedList'].includes(child.type.name));
  if (item.textContent.trim() || hasNestedList) return false;
  return liftEmptyListParagraph(editor);
}
function applyCodeFenceLanguage(editor) {
  if(!config.value.editing.codeBlockAssistance)return false;
  const { selection }=editor.state;
  if (!selection.empty) return false;
  const $from=selection.$from;
  if ($from.parent.type.name!=='codeBlock' || /^\\begin\{verbatim\*?\}/.test($from.parent.attrs.listingSource??'')) return false;
  const text=$from.parent.textContent;
  const language=text.trim().toLowerCase();
  if ($from.parentOffset!==text.length || !codeFenceLanguages.has(language)) return false;
  const position=$from.before();
  const transaction=editor.state.tr
    .delete(position+1,position+1+text.length)
    .setNodeMarkup(position,undefined,{...$from.parent.attrs,language});
  transaction.setSelection(TextSelection.create(transaction.doc,position+1));
  editor.view.dispatch(transaction);
  return true;
}
let hashHeading=null;
function typeHybridHeading(view,from,to,text){
  if(!(view.dom.hasAttribute('data-lua-document')||document.body.classList.contains('native-tex-rich-edit'))||view.composing||from!==to)return false;
  const {doc,selection}=view.state;
  const pos=doc.resolve(from);
  const continuing=hashHeading?.doc===doc&&hashHeading.pos===from&&pos.parent.type===view.state.schema.nodes.heading;
  if(continuing&&text===' '){
    hashHeading=null;
    return true;
  }
  if(text!=='#'||!selection.empty||selection.from!==from||pos.parent.content.size||
     !(pos.parent.type===view.state.schema.nodes.paragraph||continuing))return false;
  const level=continuing?pos.parent.attrs.level+1:1;
  const type=view.state.schema.nodes.heading;
  if(level>3||!pos.node(-1).canReplaceWith(pos.index(-1),pos.index(-1)+1,type))return false;
  view.dispatch(view.state.tr.setBlockType(from,to,type,{level}));
  hashHeading={doc:view.state.doc,pos:from};
  return true;
}
// A mixed selection must never reach the prose Tab shortcuts that replace text.
function selectionTouchesCode({doc,selection}) {
  const {from,to,$from,$to}=selection;
  if($from.sameParent($to)&&selection instanceof TextSelection)return $from.parent.type.name==='codeBlock';
  let found=false;
  doc.nodesBetween(from,to,node=>{
    if(node.type.name==='codeBlock')found=true;
    return !found;
  });
  return found;
}
function applyCodeEdit(view,from,to,key) {
  const start=view.state.doc.resolve(from),end=view.state.doc.resolve(to);
  if(!view.editable||start.parent.type.name!=='codeBlock'||!start.sameParent(end))return false;
  const edit=codeEdit(start.parent.textContent,start.parentOffset,end.parentOffset,key,start.parent.attrs.language,config.value.editing.codeBlockAssistance);
  if(!edit)return false;
  dispatchCodeEdit(view,start.start(),edit,['Tab','Shift-Tab','Comment'].includes(key));
  return true;
}
function dispatchCodeEdit(view,base,edit,separate){
  const tr=view.state.tr;
  if(edit.insert!==undefined)tr.insertText(edit.insert,base+edit.from,base+edit.to);
  if(separate)closeHistory(tr);
  const backwards=view.state.selection.anchor>view.state.selection.head;
  const anchor=base+edit.anchor,head=base+edit.head;
  tr.setSelection(TextSelection.create(tr.doc,backwards?head:anchor,backwards?anchor:head));
  view.dispatch(tr.scrollIntoView());
  // Keep the next typed argument or snippet field separate from acceptance.
  if(separate&&tr.docChanged)view.dispatch(closeHistory(view.state.tr));
}
const Shortcuts = Extension.create({
  name:'documentShortcuts',
  addProseMirrorPlugins:()=>[new Plugin({props:{
    handleKeyDown(view,event){
      if(event.isComposing||view.composing||event.keyCode===229||event.defaultPrevented)return false;
      const key=codeKey(event);
      const {from,to,$from,$to}=view.state.selection;
      // ProseMirror's joinBackward can turn a listing into prose or discard it
      // when its first line is blank. Empty blocks keep their normal exit keys.
      if(from===to&&$from.parent.type.name==='codeBlock'&&$from.parent.content.size&&
          !event.ctrlKey&&!event.metaKey&&!event.altKey&&
          ((event.key==='Backspace'&&$from.parentOffset===0)||
           (event.key==='Delete'&&$from.parentOffset===$from.parent.content.size)))return true;
      if(key==='Enter'&&applyCodeFenceLanguage(editor))return true;
      // Braces arrive through handleTextInput, after the IME and keyboard layout.
      if(key&&!isPairKey(key)&&$from.parent.type.name==='codeBlock'&&$from.sameParent($to)){
        if((key==='Tab'||key==='Shift-Tab')&&editor.isActive('table'))return false;
        if(applyCodeEdit(view,from,to,key)||key==='Tab'||key==='Shift-Tab')return true;
      }
      if(event.ctrlKey||event.metaKey||event.altKey)return false;
      if(!event.shiftKey && (event.key==='ArrowDown'||event.key==='ArrowUp') &&
          selectedParagraph(view.state.selection)){
        // Leave a whole paragraph from its directional edge, even after a backwards drag.
        const down=event.key==='ArrowDown';
        const edge=view.state.doc.resolve(down?$to.after():$from.before());
        const adjacent=down?edge.nodeAfter:edge.nodeBefore;
        if(adjacent && !['paragraph','heading'].includes(adjacent.type.name))return false;
        const target=adjacent ? edge.pos+(down?1:-1) : (down?to:from);
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc,target)).scrollIntoView());
        return true;
      }
      if(!['#',' '].includes(event.key))return false;
      return typeHybridHeading(view,from,to,event.key);
    },
    handleTextInput(view,from,to,text,defaultTransaction) {
      const commandTrigger = text === '`' || text === '\\' || text === '$';
      if (view.composing || (commandTrigger && defaultTransaction().getMeta('composition'))) {
        backticks=null;
        return false;
      }
      const parent = view.state.doc.resolve(from).parent;
      if((text==='#'||text===' ')&&!defaultTransaction().getMeta('composition')&&typeHybridHeading(view,from,to,text))return true;
      if (text === '`' && parent.type.name !== 'codeBlock') {
        const now=performance.now();
        const continued=backticks && now-backticks.time<650 && backticks.doc===view.state.doc && backticks.pos===from && from===to;
        if (continued && backticks.count===2 && view.state.doc.textBetween(from-1,from)==='`') {
          backticks=null;
          const chain=editor.chain().deleteRange({from:from-1,to:from});
          if(parent.content.size>1)chain.splitBlock();
          chain.setCodeBlock().run();
        } else if (continued && backticks.count===1) {
          // The first press only changed stored marks. Do not let that code
          // mark leak into the literal produced by the second press.
          view.dispatch(view.state.tr.setStoredMarks(backticks.marks).insertText('`',from,to).setStoredMarks(backticks.marks));
          backticks={time:now,count:2,doc:view.state.doc,pos:view.state.selection.from};
        } else {
          const marks=(view.state.storedMarks ?? view.state.selection.$from.marks()).filter(mark=>mark.type.name!=='code');
          editor.commands.toggleCode();
          backticks={time:now,count:1,doc:view.state.doc,pos:view.state.selection.from,marks};
        }
        return true;
      }
      backticks=null;
      if (parent.type.name === 'codeBlock') return !defaultTransaction().getMeta('composition') &&
        isPairKey(text)&&applyCodeEdit(view,from,to,text);
      if (replaceTypedLigatures(view,from,to,text,defaultTransaction)) return true;
      if(text==='\\'){
        if(view.state.selection.from!==from||view.state.selection.to!==to)
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc,from,to)));
        showCommands();
        return true;
      }
      const mathInput=config.bindings.scopes.get('editor').some(binding=>binding.command==='dollar' &&
        !binding.second && binding.first===text);
      if(!mathInput){
        // marksAcross drops a non-inclusive wrapper when the selection
        // ends exactly at its closing brace. A replacement wholly inside
        // the same text run still belongs to that wrapper.
        const {selection,storedMarks}=view.state;
        if(from===to||selection.from!==from||selection.to!==to||storedMarks||!text)return false;
        const run=selection.$from.nodeAfter;
        if(!run?.isText||run.nodeSize!==to-from)return false;
        const style=view.state.schema.marks.latexStyle.isInSet(run.marks);
        if(!style)return false;
        const tr=defaultTransaction();
        if(tr.getMeta('composition')||tr.doc.textBetween(from,from+text.length)!==text)return false;
        view.dispatch(tr.addMark(from,from+text.length,style));
        return true;
      }
      const previous=view.state.doc.resolve(from).nodeBefore;
      if(previous?.type.name==='math' && !previous.attrs.latex && !previous.attrs.display) {
        insertFormula(editor, true, '', { from: from - previous.nodeSize, to: from });
        return true;
      }
      insertMath();
      return true;
    },
  }})],
  addKeyboardShortcuts() {
    const enterFormula = forward => {
      const { selection, doc }=this.editor.state;
      if(!selection.empty)return false;
      const $from=selection.$from;
      const isMath=node=>['math','mathBlock'].includes(node?.type.name);
      let position=-1;
      if(isMath(forward?$from.nodeAfter:$from.nodeBefore)) {
        const node=forward?$from.nodeAfter:$from.nodeBefore;
        position=selection.from-(forward?0:node.nodeSize);
      } else if($from.parent.inlineContent) {
        // A click just past a formula can land after its trailing space.
        // Cross that whitespace in the same keypress so entering needs one arrow.
        const textOffset=$from.textOffset;
        const textNode=$from.parent.maybeChild($from.index());
        if(!textNode?.isText)return false;
        if(forward) {
          const rest=$from.parent.textBetween($from.parentOffset,$from.parentOffset+textNode.nodeSize-textOffset,'\0','\0');
          if(!/^\s*$/.test(rest))return false;
          const boundary=$from.pos+textNode.nodeSize-textOffset;
          if(isMath(doc.resolve(boundary).nodeAfter))position=boundary;
        } else if(textOffset>0) {
          const prefix=$from.parent.textBetween($from.parentOffset-textOffset,$from.parentOffset,'\0','\0');
          if(!/^\s*$/.test(prefix))return false;
          const boundary=$from.pos-textOffset;
          const node=doc.resolve(boundary).nodeBefore;
          if(isMath(node))position=boundary-node.nodeSize;
        }
      }
      if(position<0)return false;
      const field=this.editor.view.nodeDOM(position)?.querySelector('math-field');
      if(!field)return false;
      focusMathKeyboard(field);
      field.executeCommand(forward?'moveToMathfieldStart':'moveToMathfieldEnd');
      return true;
    };
    return {
      ArrowRight:()=>enterFormula(true),
      ArrowLeft:()=>enterFormula(false),
      Delete:()=>{
        if(deleteColumnBreak(this.editor,1))return true;
        const {selection,doc}=this.editor.state;
        const {$head}=selection;
        // Forward deletion has no following boundary at the end of a paper.
        // Tiptap's default deleteCurrentNode also deletes an empty last
        // paragraph backwards, moving subsequent typing to the previous line.
        return selection.empty && $head.depth===1 && $head.parent.type.name==='paragraph' &&
          $head.parent.content.size===0 && $head.after()===doc.content.size;
      },
      Backspace:()=>{
        if(deleteColumnBreak(this.editor,-1))return true;
        const { selection, doc }=this.editor.state;
        if (selection instanceof NodeSelection && selection.node.type.name === 'mathBlock') {
          const previous=Selection.findFrom(doc.resolve(selection.from),-1,true);
          const tr=this.editor.state.tr.deleteSelection();
          if (previous) tr.setSelection(previous.map(tr.doc,tr.mapping));
          this.editor.view.dispatch(tr.scrollIntoView());
          return true;
        }
        if(!selection.empty)return false;
        const $from=selection.$from;
        if($from.parent.type.name==='paragraph' && $from.parentOffset===0 &&
            ['center','right'].includes($from.parent.attrs.align)) {
          this.editor.view.dispatch(this.editor.state.tr.setNodeMarkup($from.before(),undefined,{
            ...$from.parent.attrs,align:'left',
          }));
          return true;
        }
        if(this.editor.commands.undoInputRule())return true;
        const node=$from.nodeBefore;
        // A hard break with an empty line after it keeps the paragraph one line
        // tall. Deleting the last character of that line also removes the break,
        // so the text returns to the previous line instead of leaving a gap.
        if($from.parentOffset===$from.parent.content.size) {
          const parent=$from.parent;
          const last=parent.childCount>0?parent.child(parent.childCount-1):null;
          const before=parent.childCount>1?parent.child(parent.childCount-2):null;
          const trailingBreak=last?.type.name==='hardBreak'?last
            :last?.isText&&last.nodeSize===1&&before?.type.name==='hardBreak'?before:null;
          if(trailingBreak) {
            const from=selection.from-(last?.type.name==='hardBreak'?last.nodeSize:last.nodeSize+trailingBreak.nodeSize);
            this.editor.view.dispatch(this.editor.state.tr.delete(from,selection.from).scrollIntoView());
            return true;
          }
        }
        if(['math','mathBlock'].includes(node?.type.name)) {
          // Treat a formula as one object: the first press selects it whole,
          // the next press lets ProseMirror delete the selection.
          const position=selection.from-node.nodeSize;
          this.editor.view.focus();
          this.editor.view.dispatch(this.editor.state.tr.setSelection(NodeSelection.create(doc,position)));
          return true;
        }
        const paragraph=$from.parent;
        if(paragraph.type.name!=='paragraph'||$from.parentOffset!==0)return false;
        if(paragraph.attrs.indentLevel>0)return outdentCurrentLine(this.editor);
        if(paragraph.content.size===0) {
          let listItemDepth=0;
          const listDepths=[];
          for(let depth=1;depth<=$from.depth;depth++) {
            const type=$from.node(depth).type.name;
            if(type==='listItem')listItemDepth=depth;
            if(type==='bulletList'||type==='orderedList')listDepths.push(depth);
          }
          if(!listItemDepth && ['bulletList','orderedList'].includes(doc.resolve($from.before()).nodeBefore?.type.name)) {
            const before=$from.before();
            const previous=Selection.findFrom(doc.resolve(before),-1,true);
            if(previous) {
              const tr=this.editor.state.tr.delete(before,$from.after());
              this.editor.view.dispatch(tr.setSelection(previous.map(tr.doc,tr.mapping)).scrollIntoView());
              return true;
            }
          }
          if(listItemDepth&&listDepths.length) {
            const item=$from.node(listItemDepth);
            const hasNestedList=item.content.content.some(child=>['bulletList','orderedList'].includes(child.type.name));
            if(!item.textContent.trim()&&!hasNestedList) {
              return liftEmptyListParagraph(this.editor,listDepths.length);
            }
          }
        }
        return false;
      },
      Enter:()=>Boolean(projectExplorer?.active && this.editor.state.selection.empty && this.editor.state.selection.$from.parentOffset===this.editor.state.selection.$from.parent.content.size && exitProjectHeading(this.editor))||
        splitColumnParagraph(this.editor)||splitSpacedParagraph(this.editor)||applyCodeFenceLanguage(this.editor)||exitEmptyListItem(this.editor),
      Tab:()=>{
        if(this.editor.isActive('table'))return false;
        if (selectionTouchesCode(this.editor.state)) return false;
        const { selection }=this.editor.state;
        if (!selection.empty && !wholeBlockSelection(selection)) {
          this.editor.view.dispatch(this.editor.state.tr.insertText('    '));
          return true;
        }
        if (listItemDepthAt(selection.$from)) {
          if (!canIndentList(this.editor,listItemLevelAt) || indentListItem(this.editor)) return true;
          // A single-item list has no previous sibling to sink under. Fall back
          // to plain text indentation instead of letting Tab move the focus
          // out of the editor.
          this.editor.view.dispatch(this.editor.state.tr.insertText('    '));
          return true;
        }
        if (!selection.empty) {
          if (setParagraphIndent(this.editor,true)) return true;
          this.editor.view.dispatch(this.editor.state.tr.insertText('    '));
          return true;
        }
        this.editor.view.dispatch(this.editor.state.tr.insertText('    '));
        return true;
      },
      'Shift-Tab':()=>{
        if(this.editor.isActive('table'))return false;
        const { selection }=this.editor.state;
        const { $from, empty }=selection;
        if (selectionTouchesCode(this.editor.state)) return false;
        if (!selection.empty && !wholeBlockSelection(selection)) {
          this.editor.view.dispatch(this.editor.state.tr.deleteSelection());
          return true;
        }
        if (listItemDepthAt($from)) {
          // At the outermost level there is nothing left to lift; keep the
          // focus in the editor instead of falling through to the browser.
          this.editor.chain().focus().liftListItem('listItem').run();
          return true;
        }
        if (!selection.empty) return setParagraphIndent(this.editor,false);
        if (empty && !$from.parent.type.spec.code) {
          const spaces=/ {1,4}$/.exec($from.parent.textBetween(0,$from.parentOffset,'\0','\0'));
          if (spaces) this.editor.view.dispatch(this.editor.state.tr.delete($from.pos-spaces[0].length,$from.pos));
        } else outdentCurrentLine(this.editor);
        return true;
      },
    };
  },
});
const paper=document.querySelector('#editor');
const documentPage=document.createElement('div');documentPage.className='document-page';
paper.before(documentPage);documentPage.append(paper);
paper.replaceChildren();
const paperScrollPane=paper.closest('main');
const paperScrollTop=()=>parseFloat(getComputedStyle(paperScrollPane).scrollPaddingTop)||0;
editor=new Editor({
  element:paper,
  editorProps:{
    attributes:inputAttributes,
    handleKeyDown(view,event){
      return Boolean(projectDocument.composition&&!event.isComposing&&['Backspace','Delete'].includes(event.key)&&
        replaceProjectSelection(view,''));
    },
    handleDOMEvents:{beforeinput(view,event){
      if(event.target!==view.dom||!projectDocument.composition||event.isComposing||!event.cancelable||
        event.inputType!=='insertText'||!event.data||!replaceProjectSelection(view,event.data))return false;
      event.preventDefault();
      return true;
    }},
    handlePaste(view,_event,slice){
      const node=slice.content.firstChild;
      return Boolean(projectDocument.composition&&slice.content.childCount===1&&node.type.name==='paragraph'&&
        node.childCount===1&&node.firstChild.isText&&!node.firstChild.marks.length&&replaceProjectSelection(view,node.textContent));
    },
    scrollThreshold:{get top(){return paperScrollTop();},right:0,bottom:0,left:0},
    scrollMargin:{get top(){return paperScrollTop()+5;},right:5,bottom:5,left:5},
  },
  extensions:[CounterDirective,AppendixStart,MatterStart,LayoutCommand,Lipsum.configure({expandPreview:!nativeOnlyAcceptance()}),ProjectRegion,PageLayoutHistory,ConfigurableStarterKit,LanguageCodeBlock,MultiSelection.configure({isMac}),PaperBehavior,TextStyle,LatexStyle,TextCommand,TypedSpace,DateCommand,BreakableWord,Underline,Superscript,Subscript,SmallCaps,Boxed,Circled,PageBreak,MultiColumn,HistoryTable,TableRow,TableCell,TableHeader,TblrSource,TabularxSource,NiceMatrixSource,TabbingSource,Raw,RawInline,DocumentImage.configure({resolveAsset:resolveRenderedGraphic}),TheoremBlock,TheoremReplay,DescriptionList,DescriptionItem,MathNode,MathBlock,...(nativeOnlyAcceptance()?[]:[MathGlue]),Ref.configure({externalLabels:currentExternalLabels}),Cite.configure({library:()=>projectCitationLookup??citationLibrary,preview:()=>({style:paper.dataset.citationStyle||null})}),Footnote,MarginNote,Label,Index,Acronym,AcronymList,Glossary,GlossaryList,Subfigures,TableOfContents,ListOfFigures,ListOfTables,ListOfAlgorithms,Shortcuts],
  content:'<p></p>',
});
const codeAssistOptions={
  read(){
    const {view}=editor;
    const {$from,$to}=view.state.selection;
    if(!view.editable||view.composing||$from.parent.type.name!=='codeBlock'||!$from.sameParent($to)||
       !$from.parent.attrs.language)return null;
    return {id:$from.start(),text:$from.parent.textContent,language:$from.parent.attrs.language,
      from:$from.parentOffset,to:$to.parentOffset};
  },
  anchor:state=>editor.view.coordsAtPos(state.id+state.from),
  codeNode:state=>editor.view.nodeDOM(state.id-1)?.querySelector('code'),
  write:edit=>dispatchCodeEdit(editor.view,editor.state.selection.$from.start(),edit,true),
  enabled:()=>config.value.interface.suggestions,
};
let codeAssist;
function configureCodeAssist(){
  if(config.value.editing.codeBlockAssistance){
    codeAssist??=installCodeAssist(editor.view.dom,codeAssistOptions);
  }else{
    codeAssist?.destroy();
    codeAssist=null;
  }
}
configureCodeAssist();
editor.on('destroy',()=>codeAssist?.destroy());
function installMarginSelection(editor,page,paper) {
  let drag=null;
  const listRowAt=y=>document.elementsFromPoint(paper.getBoundingClientRect().right-2,y).find(el=>el.matches('li p') && paper.contains(el));
  const blockAt=(clientY)=>{
    const paperRect=paper.getBoundingClientRect();
    const listRow=listRowAt(clientY);
    if(listRow){
      const pos=editor.view.posAtDOM(listRow,0),bounds=listRow.getBoundingClientRect();
      const start=editor.view.posAtCoords({left:bounds.left+1,top:clientY});
      const end=visualLineEnd(editor.view,listRow,bounds.right+1,clientY);
      if(end && start)return {from:Math.max(pos,start.pos),to:pos+end.offset};
    }
    const hit=editor.view.posAtCoords({left:paperRect.left+2,top:clientY});
    if (!hit) return null;
    const $pos=editor.state.doc.resolve(Math.max(0,Math.min(hit.pos,editor.state.doc.content.size)));
    let depth=$pos.depth;
    while(depth>0 && !$pos.node(depth).isTextblock) depth--;
    if (!depth) return null;
    return {from:$pos.before(depth)+1,to:$pos.after(depth)-1};
  };
  const extend=(clientY)=>{
    if (!drag) return;
    const block=blockAt(clientY);
    if (!block) return;
    const doc=editor.state.doc;
    const from=Math.min(drag.from,block.from), to=Math.max(drag.to,block.to);
    editor.view.dispatch(editor.state.tr
      .setSelection(TextSelection.between(doc.resolve(from),doc.resolve(to)))
      .scrollIntoView());
  };
  for(const type of ['pointerdown','keydown','beforeinput','compositionstart','focusout'])page.addEventListener(type,()=>rememberLineEnd(editor.view,null),true);
  page.addEventListener('click',event=>{
    if(event.detail!==1 || event.shiftKey || event.button!==0 || !editor.state.selection.empty ||
        !document.getSelection()?.isCollapsed ||
        event.target.closest('math-field,[contenteditable=false]'))return;
    const section=event.target.closest('[data-multicol]');
    const block=section??event.target.closest('p,h1,h2,h3,pre');
    if(!block || !editor.view.dom.contains(block))return;
    if(!section&&!editor.view.dom.hasAttribute('data-lua-document'))return;
    const end=section?columnHit(editor.view,section,event.target,event.clientX,event.clientY):
      visualLineEnd(editor.view,block,event.clientX,event.clientY);
    if(!end?.endpoint || !section&&!end.upstream)return;
    const pos=editor.view.posAtDOM(end.endpoint.node,end.endpoint.offset);
    if(pos!==editor.state.selection.head)editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc,pos)));
    rememberLineEnd(editor.view,end);
    document.getSelection().collapse(end.endpoint.node,end.endpoint.offset);
  });
  page.addEventListener('mousedown',event=>{
    if (event.button!==0 || event.isComposing) return;
    const paperRect=paper.getBoundingClientRect();
    const pageRect=page.getBoundingClientRect();
    if(!document.body.classList.contains('native-tex-hybrid') && event.clientX>=paperRect.right && event.clientX<=pageRect.right){
      const probe=editor.view.posAtCoords({left:paperRect.right-1,top:event.clientY});
      if(!probe)return;
      const head=editor.state.doc.resolve(probe.pos);
      if(!head.depth || !head.parent.isTextblock)return;
      const end=visualLineEnd(editor.view,editor.view.nodeDOM(head.before()),event.clientX,event.clientY);
      if(end){
        const pos=head.start()+end.offset;
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc,event.shiftKey?editor.state.selection.anchor:pos,pos)));
        editor.view.focus();
        if(!event.shiftKey && end.endpoint){
          rememberLineEnd(editor.view,end);
          document.getSelection().collapse(end.endpoint.node,end.endpoint.offset);
        }
        event.preventDefault();
      }
      return;
    }
    const marginEdge=listRowAt(event.clientY)?.getBoundingClientRect().left??paperRect.left;
    if (event.clientX>=marginEdge || event.clientX<pageRect.left) return;
    const block=blockAt(event.clientY);
    if (!block) return;
    event.preventDefault();
    drag={...block};
    editor.view.focus();
    extend(event.clientY);
    const move=pointer=>{ if(pointer.buttons)extend(pointer.clientY); };
    const finish=()=>{
      document.removeEventListener('mousemove',move,true);
      document.removeEventListener('mouseup',finish,true);
      drag=null;
    };
    document.addEventListener('mousemove',move,true);
    document.addEventListener('mouseup',finish,true);
  });
}
installMarginSelection(editor,documentPage,paper);
const syncedTableNodes=new WeakMap();
function syncTableAttributes() {
  editor.state.doc.descendants((node, position) => {
    if (node.type.name !== 'table') return;
    const dom = editor.view.nodeDOM(position);
    const table = dom?.tagName === 'TABLE' ? dom : dom?.querySelector?.('table');
    if (!table || syncedTableNodes.get(table)===node) return;
    syncedTableNodes.set(table,node);
    syncTabularxWidths(table,node.attrs.tabu??node.attrs.tabularx??node.attrs.nicematrix??node.attrs.threeparttable??node.attrs.floatSource);
    const floatSource=node.attrs.floatSource?.open??node.attrs.tabularx?.source??node.attrs.tblr?.source;
    const floatEnvironment=node.attrs.floatSource?.open
      ?/^\s*\\begin\{([^{}]+)\}/.exec(node.attrs.floatSource.open)?.[1]
      :/^\s*\\begin\{(table\*?)\}/.exec(floatSource??'')?.[1];
    if(floatEnvironment)table.dataset.floatEnvironment=floatEnvironment;
    else delete table.dataset.floatEnvironment;
    if(node.attrs.floatType)table.dataset.floatType=node.attrs.floatType;
    else delete table.dataset.floatType;
    table.dataset.sideways=String(Boolean(node.attrs.sideways));
    if(node.attrs.sidecap)table.dataset.sidecap='true';
    else delete table.dataset.sidecap;
    if(node.attrs.sidecapEnvironment)table.dataset.sidecapEnvironment=node.attrs.sidecapEnvironment;
    else delete table.dataset.sidecapEnvironment;
    if(node.attrs.sidecapRelWidth)table.dataset.sidecapRelWidth=node.attrs.sidecapRelWidth;
    else delete table.dataset.sidecapRelWidth;
    if(node.attrs.sidecapVpos)table.dataset.sidecapVpos=node.attrs.sidecapVpos;
    else delete table.dataset.sidecapVpos;
    table.toggleAttribute('data-float-centered',Boolean(floatEnvironment&&node.attrs.centered));
    if(node.attrs.placement)table.dataset.placement=node.attrs.placement;
    else delete table.dataset.placement;
    if(node.attrs.tblr)table.dataset.tblr='';
    else delete table.dataset.tblr;
    if (node.attrs.columns) table.dataset.columns = node.attrs.columns;
    else delete table.dataset.columns;
    syncTableColumnWidths(table,node.attrs.columns);
    if (node.attrs.booktabs) table.dataset.booktabs = 'true';
    else delete table.dataset.booktabs;
    table.dataset.borderMode=node.attrs.borderMode??'';
    if(node.attrs.leftRule)table.dataset.leftRule='true';
    else delete table.dataset.leftRule;
    if(node.attrs.rightRule)table.dataset.rightRule='true';
    else delete table.dataset.rightRule;
    if(node.attrs.middleVerticalRule)table.dataset.middleVerticalRule='true';
    else delete table.dataset.middleVerticalRule;
    table.dataset.verticalFirstRow=node.attrs.verticalFirstRow===false?'false':'true';
    if(node.attrs.topRule)table.dataset.topRule='true';
    else delete table.dataset.topRule;
    if(node.attrs.bottomRule)table.dataset.bottomRule='true';
    else delete table.dataset.bottomRule;
    if(node.attrs.midRuleMode&&node.attrs.midRuleMode!=='none')table.dataset.midRuleMode=node.attrs.midRuleMode;
    else delete table.dataset.midRuleMode;
    table.dataset.ruleStyle=node.attrs.ruleStyle??'solid';
    table.dataset.arrayStretch=String(node.attrs.arrayStretch??1);
    table.dataset.tableScale=String(node.attrs.tableScale??1);
    table.dataset.tableFontSize=node.attrs.fontSize??'';
    if(node.attrs.captionEnabled||node.attrs.caption!=null)table.dataset.captionEnabled='true';
    else delete table.dataset.captionEnabled;
    table.style.setProperty('--table-line-width',node.attrs.ruleWidth??node.attrs.borderWidth??'0.4pt');
    table.style.setProperty('--table-array-stretch',String(node.attrs.arrayStretch??1));
    const fontSizes={small:'0.9em',footnotesize:'0.8em',scriptsize:'0.7em'};
    const name=node.attrs.fontSize;
    const named=Object.hasOwn(fontSizes,name);
    table.style.setProperty('--table-font-size',named?'var(--tex-table-'+name+'-size,'+fontSizes[name]+')':name??'inherit');
    table.style.setProperty('--table-line-height',named?'var(--tex-table-'+name+'-line-height,var(--tex-line-height))':'');
    table.style.setProperty('--table-latin-family',named?'var(--tex-table-'+name+'-family,var(--tex-font-family))':'');
    table.style.setProperty('--table-scale',String(node.attrs.tableScale??1));
    if(node.attrs.columnLayout)table.dataset.columnLayout=node.attrs.columnLayout;
    else delete table.dataset.columnLayout;
    if(node.attrs.columnRules)table.dataset.columnRules='true';
    else delete table.dataset.columnRules;
    if(node.attrs.horizontalRuleMode)table.dataset.horizontalRuleMode=node.attrs.horizontalRuleMode;
    else if(node.attrs.booktabs&&(node.attrs.trailingRules?.length||node.attrs.atomicTabular||node.attrs.floatSource))table.dataset.horizontalRuleMode='stored';
    else delete table.dataset.horizontalRuleMode;
    if(node.attrs.trailingRules?.length)table.dataset.trailingRules=JSON.stringify(node.attrs.trailingRules);
    else delete table.dataset.trailingRules;
    const trailingRule=horizontalRule(node.attrs.trailingRules);
    if(trailingRule)table.dataset.trailingRule=trailingRule.name;
    else delete table.dataset.trailingRule;
    table.style.setProperty('--booktabs-bottom-width',trailingRule?.width??'');
    const wrapper=table.parentElement;
    if(wrapper.classList.contains('tableWrapper')){
      wrapper.style.marginBlockStart=node.attrs.tableGap?(node.attrs.tableGap*96/72.27)+'px':'';
      wrapper.style.marginInlineStart=node.attrs.tableOffset==null?'':(node.attrs.tableOffset*96/72.27)+'px';
    }
    if(node.attrs.align)table.dataset.tableAlign=node.attrs.align;
    else delete table.dataset.tableAlign;
    table.style.setProperty('--table-rule-width',node.attrs.borderWidth??'0.4pt');
    table.style.setProperty('--arrayrulewidth',node.attrs.borderWidth??'0.4pt');
  });
}
editor.on('update',()=>{refreshReferences(paper,editor,editor.view.dom.dataset.paragraphProfile==='xelatex');syncTableAttributes();ctexControl?.refresh();});
syncTableAttributes();
installTableHoverAddRow(editor, paper, (button,getTable,hide)=>installTableMove(editor,button,getTable,hide));
installTableResize(editor);
installImageDrop(editor,paper);
const documentFind = installDocumentFind(editor,{reveal:revealNativeSearchResult,
  scroll:scrollDocumentMatch,focusDocument:()=>nativeTexPreview?.focusInput?.(),
  revealCaption:revealCaptionMatch,
  onShow:()=>{sourceView.hideFind();projectExplorer?.hidePanels();}});
const documentOutline = installDocumentOutline(editor);
const tools=document.querySelector('#insert');
tools.replaceChildren();
function button(label, action) {
  const control=document.createElement('button');
  control.type='button'; control.textContent=label; control.dataset.sourceAction=label;
  control.addEventListener('mousedown',event=>event.preventDefault());
  control.addEventListener('click',action);
  tools.append(control);
  return control;
}
const undoButton=button('↶',undoDocument);
const redoButton=button('↷',redoDocument);
const boldButton=button('B',withNativeTextCommand('toggleBold',()=>editor.chain().focus().toggleBold().run()));
const italicButton=button('I',withNativeTextCommand('toggleItalic',()=>editor.chain().focus().toggleItalic().run()));
const underlineButton=button('U',withNativeTextCommand('toggleUnderline',()=>editor.chain().focus().toggleMark('underline').run()));
function syncUndoButtons(){
  if(desktopFolio?.active)return;
  try{
    const source=!sourceView.hidden;
    const undo=sourceModeCommits.at(-1),redo=sourceModeRedos.at(-1);
    const localSource=source&&!projectExplorer?.active;
    const canUndo=sharedDocument||localSource ? sourceView.canUndo() : source ? undo||sourceView.canUndo?.() : editor.can().undo() ||
      undo&&matchesCheckpointDocument(undo,undo.afterDoc,undo.afterPreamble,undo.after);
    const canRedo=sharedDocument||localSource ? sourceView.canRedo() : source ? redo||sourceView.canRedo?.() : editor.can().redo() ||
      redo&&matchesCheckpointDocument(redo,redo.beforeDoc,redo.beforePreamble,redo.before);
    undoButton.disabled=!canUndo;
    redoButton.disabled=!canRedo;
    if(homeRibbon?.refs){
      homeRibbon.refs.undo.disabled=!canUndo;
      homeRibbon.refs.redo.disabled=!canRedo;
    }
  }catch{}
}
editor.on('transaction',()=>{
  for(const [button,mark] of [[boldButton,'bold'],[italicButton,'italic'],[underlineButton,'underline']]) {
    button.setAttribute('aria-pressed',String(editor.isActive(mark)));
  }
  syncUndoButtons();
});
let editingMath = null;
installFormatControls(editor, tools, {isUnavailable:()=>Boolean(activeMath()),
  isParked:()=>desktopFolio?.active,applyStyle:applyTextStyle});
const headingMenu = document.createElement('select');
headingMenu.setAttribute('aria-label', t('段落样式','Paragraph style'));
const textStyleOption = new Option(t('正文','Text'), '0');
textStyleOption.dataset.zh='正文';textStyleOption.dataset.en='Text';
headingMenu.append(textStyleOption);
for (const [value, label] of [['1','section'],['2','subsection'],['3','subsubsection']]) headingMenu.append(new Option(label, value));
headingMenu.addEventListener('change', () => {
  const level = Number(headingMenu.value);
  if (level) editor.chain().focus().setHeading({ level, command:null }).run();
  else editor.chain().focus().setParagraph().run();
});
editor.on('transaction', () => { headingMenu.value = String(editor.getAttributes('heading').level ?? 0); });
// 旧工具栏不再挂载 headingMenu（样式下拉已从主页-样式移除）。
button('itemize',withNativeTextCommand('toggleBulletList',()=>editor.chain().focus().toggleBulletList().run()));
button('enumerate',withNativeTextCommand('toggleOrderedList',()=>editor.chain().focus().toggleOrderedList().run()));
button('▦',chooseTableSize).setAttribute('aria-haspopup','dialog');
// Table selection can prevent the browser default mousedown focus change.
// Explicitly hand the keyboard back before it selects a neighboring cell.
editor.view.dom.addEventListener('pointerdown', event => {
  if(event.button!==0 || event.composedPath().some(node=>node?.tagName==='MATH-FIELD'))return;
  const field=document.activeElement;
  if(field?.tagName!=='MATH-FIELD' || !editor.view.dom.contains(field) || !event.target.closest?.('td,th'))return;
  field.dispatchEvent(new Event('lineae-flush-math-input'));
  editor.view.focus();
},true);
document.addEventListener('focusin', event => {
  if (event.target.closest?.('.delimiter-input-embedded')) return;
  const field=event.composedPath().find(element=>element?.tagName==='MATH-FIELD');
  if(field || paper.contains(event.target) || event.target.closest?.('.tex-workspace')) {
    if(editingMath && editingMath!==field) editingMath.dispatchEvent(new Event('lineae-commit-fences'));
    editingMath=field ?? null;
  }
},true);
function activeMath() {
  if(document.activeElement?.tagName==='MATH-FIELD') return document.activeElement;
  return editingMath?.isConnected ? editingMath : null;
}
function preserveMathSelection(field, update) {
  const model=field._mathfield?.model;
  const selection=structuredClone(field.selection);
  const paths=model && selection.ranges.map(range=>range.map(offset=>mathPositionPath(model,offset)));
  update();
  const updated=field._mathfield?.model;
  if (!paths || !updated) return;
  const ranges=paths.map((range,index)=>range.map((path,end)=>{
    const offset=mathOffsetAtPath(updated,path);
    return offset>=0 ? offset : Math.min(selection.ranges[index][end],field.lastOffset);
  }));
  field.selection={...selection,ranges};
}
function addAlignmentPair(field) {
  const position=field.closest('[data-math-view]')?.getMathPosition?.();
  const node=typeof position==='number' && editor.state.doc.nodeAt(position);
  const latex=node && appendAlignmentPair(node.attrs.latex);
  if (!latex) return false;
  preserveMathSelection(field,()=>editor.view.dispatch(
    editor.state.tr.setNodeMarkup(position,undefined,{...node.attrs,latex}),
  ));
  return true;
}
function arrayAtCaret(field) {
  const model=field._mathfield?.model;
  if(!model)return null;
  for(let atom=model.at(field.position);atom;atom=atom.parent) {
    if(atom.type==='array')return atom;
  }
  return null;
}
function emptyCell(array,row,col) {
  const branch=array.branch([row,col]);
  return Array.isArray(branch)&&branch.length===1&&branch[0]?.type==='first';
}
// Add a row or column to the matrix that holds the caret. MathLive inserts the
// structure; the cells it leaves empty get a visible placeholder box. Doing this
// on the model keeps the change local: rewriting field.value reparsed the whole
// formula and could land the box in a different matrix.
// Returns false when the caret is not inside a matrix, so the caller can apply
// the command to the surrounding table instead.
function fillMatrixAxis(field, axis) {
  if (axis==='column' && addAlignmentPair(field)) return true;
  field.focus();
  const model=field._mathfield?.model;
  const array=arrayAtCaret(field);
  const branch=model?.at(field.position)?.parentBranch;
  const caret=Array.isArray(branch)?branch:null;
  if (!array || !caret) return false;
  const [row,col]=caret;
  const selection=structuredClone(field.selection);
  const original=selection.ranges.map(range=>range.map(offset=>model.at(offset)));
  field.executeCommand(axis==='row'?'addRowAfter':'addColumnAfter');
  // MathLive may replace the array atom when the structure changes, so look it
  // up again instead of mutating the one captured before the command.
  const updated=arrayAtCaret(field) ?? array;
  const rows=updated.rowCount, cols=updated.colCount;
  const added=[];
  if (axis==='row') {
    const target=Math.min(row+1,rows-1);
    for (let column=0;column<cols;column++) added.push([target,column]);
  } else {
    const target=Math.min(col+1,cols-1);
    for (let line=0;line<rows;line++) added.push([line,target]);
  }
  for (const [line,column] of added) {
    if (!emptyCell(updated,line,column)) continue;
    const offset=model.offsetOf(updated.branch([line,column])[0]);
    if (offset<0) continue;
    field.position=offset;
    field.executeCommand(['insert','\\placeholder{}']);
  }
  // Keep the caret where the author left it; only the new cells are filled.
  const ranges=original.map(range=>range.map(atom=>model.offsetOf(atom)));
  if (ranges.every(range=>range.every(offset=>offset>=0))) field.selection={...selection,ranges};
  field.dispatchEvent(new Event('input',{bubbles:true}));
  return true;
}
// Ctrl+E R / C inside a table cell that holds a formula: the formula has no
// matrix to grow, so the command belongs to the table around it.
function editTableAxis(axis) {
  if (!editor.isActive('table')) return;
  const chain=editor.chain().focus(undefined,{scrollIntoView:false});
  if (axis==='row') chain.addRowAfter().run();
  else chain.addColumnAfter().run();
}
function addMatrixRow() {
  if(nativeTexPreview?.hasNativeMathFocus?.()&&nativeTexPreview.runMathCommand('addRow'))return true;
  const added=addNativeTableAxis('row');
  if(added!==undefined)return added;
  const field=activeMath();
  if(!field) { editor.chain().focus(undefined,{scrollIntoView:false}).addRowAfter().run(); return; }
  if(!fillMatrixAxis(field,'row')) editTableAxis('row');
}
function addMatrixColumn() {
  if(nativeTexPreview?.hasNativeMathFocus?.()&&nativeTexPreview.runMathCommand('addColumn'))return true;
  const added=addNativeTableAxis('column');
  if(added!==undefined)return added;
  const field=activeMath();
  if(!field) { editor.chain().focus(undefined,{scrollIntoView:false}).addColumnAfter().run(); return; }
  if(!fillMatrixAxis(field,'column')) editTableAxis('column');
}
button('＋ Row',addMatrixRow);
button('＋ Column',addMatrixColumn);
button('$',()=>insertMath());
button('$$',()=>insertMath(true)).dataset.shortcut='editor.insertDisplayMath';
const projectDocument=new ProjectDocumentSession();
let projection, syncApplying = false, syncPending = false, sourceToolbar, projectExplorer, projectFileKind, projectPresentation;
installWordWrapping(editor.view,()=>!syncApplying && (editor.view.dom.hasAttribute('data-lua-document')||document.body.classList.contains('native-tex-hybrid')),isMac);
function currentExternalLabels(){
  const project=projectExplorer?.model;
  if(!project?.mainFileId||!editor?.state)return [];
  const main=project.file(project.mainFileId);
  return main?projectExternalLabels(project,editor.state.doc.attrs.layoutPreamble??'',main.path):[];
}
function projectReferenceLabels(){return collectReferenceLabels(editor.state.doc,null,currentExternalLabels());}
let settingsPanel,engineFrame,compositionActive=false;
let standaloneChoice='auto',standaloneKey=null,preferenceError='';
let splitMapping;
function splitBlocks(text) {
  if (syncPending || projection?.text !== text) return [];
  const doc=editor.state.doc;
  if (splitMapping?.doc === doc && splitMapping.projection === projection) return splitMapping.blocks;
  const positions=[];
  doc.forEach((_,position)=>positions.push(position));
  const crlf=text.includes('\r\n');
  const normalize=offset=>crlf ? text.slice(0,offset).replace(/\r\n/g,'\n').length : offset;
  const blocks=projection.blocks.filter(block=>block.count).map(block=>({
    from:normalize(block.from), to:normalize(block.to),
    first:positions[block.index], last:positions[block.index+block.count-1],
  }));
  splitMapping={doc,projection,blocks};
  return blocks;
}
function missingLyryxStyle() {
  if(activeEngine!=='xelatex')return false;
  const style=path=>path.split('/').at(-1)==='LyryxMathStyle.sty';
  const files=projectExplorer?.model?.files;
  return files
    ? ![...files.values()].some(file=>!file.missing&&style(file.path))
    : !projectAssets().some(([path])=>style(path));
}
let projectDiagnosticsContext=null;
const sourceView = createSourceWorkspace({
  configurableKeys: true,
  onFind:()=>{documentFind.hide();projectExplorer?.hidePanels();},
  page: documentPage,
  previewRange(offset, text) {
    const blocks = splitBlocks(text);
    const block = blocks.find(entry => offset < entry.to) ?? blocks.at(-1);
    if (!block) return;
    const first=editor.view.nodeDOM(block.first);
    const last=editor.view.nodeDOM(block.last);
    if (first?.getBoundingClientRect && last?.getBoundingClientRect)
      return [first.getBoundingClientRect().top,last.getBoundingClientRect().bottom];
  },
  sourceRange(y, text) {
    const blocks = splitBlocks(text);
    return (blocks.find(entry => editor.view.nodeDOM(entry.last)?.getBoundingClientRect?.().bottom > y) ?? blocks.at(-1))?.from;
  },
  getPreferences:()=>config.value,
  missingLyryxStyle,
  getProjectContext:()=>{
    const project=projectExplorer?.model;
    if(!project)return null;
    const path=project.file(project.activeFileId)?.path ?? filename;
    const mainPath=project.mainFileId && project.file(project.mainFileId)?.path;
    if(projectDiagnosticsContext?.files===project.files && projectDiagnosticsContext.path===path &&
      projectDiagnosticsContext.mainPath===mainPath)return projectDiagnosticsContext;
    return projectDiagnosticsContext={path,mainPath,files:project.files};
  },
  getEngine:()=>activeEngine,
  onSourceFontChange:value=>{if(config.value.interface.sourceFontSize!==value)config.updateInterface({sourceFontSize:value});},
  render: text => {
    if (projectFileKind === 'bib') return;
    if (editor.view.composing) return false;
    if(documentAuthored && !syncPending && text===sourceModeEntry && editor.state.doc===sourceModeDoc)return;
    // Opening Split can request the preview that load() has just mounted.
    if (!projectExplorer?.active && !syncPending && text === importedSource &&
        projection?.text === text && importedSnapshot === JSON.stringify(editor.getJSON())) return;
    load(text, false, !projectExplorer?.active && sourceModeEntry!==undefined,
      {requireDocumentEnd:true,reconcile:true});
  },
  onPreviewZoom: value => setZoom(value),
  onChange: () => { documentFind.hide(); syncPending = true; scheduleEngine(); projectExplorer?.changed(); nativeTexPreview?.refresh(); ctexControl?.refresh(); scheduleDesktopTitle(); },
  onLayout: () => { updateSourceButton(); nativeTexPreview?.documentModeChanged?.(); syncViewZoom(); },
  onStatusChange:()=>{documentStatus?.schedule();if(sharedDocument||!sourceView.hidden)syncUndoButtons();},
  metadata: () => ({name: filename, saved: savedSource, path:projectExplorer?.active?filename:'main.tex'}),
  async openProblemFile(path){
    const project=projectExplorer?.model;
    const file=project?.files.get(path);
    if(project ? !file || file.missing || !['tex','bib'].includes(file.kind) : path!=='main.tex')return false;
    setSourceMode(true);
    if(sourceView.hidden)return false;
    if(!project)return true;
    if(project.activeFileId!==file.id)await projectExplorer.openFile(file.id);
    return projectExplorer.model===project && project.activeFileId===file.id;
  },
});
let sourceModeEntry,sourceModeCommits=[],sourceModeRedos=[];
// A saved rich state can be restored after previewing source or closing a project.
// Only remember ownership for those checkpoints, never by comparing TeX strings.
const authoredStates=new WeakSet();
const sourceHistories=new WeakMap();
function captureStandaloneState(){
  const state=editor.state;
  if(documentAuthored)authoredStates.add(state);
  sourceHistories.set(state,standaloneSourceHistory);
  return state;
}
function checkpointLayoutMatches(checkpoint,expected){
  if(!checkpoint.owner||checkpoint.owner===projectExplorer?.model?.activeFileId)return true;
  const current=projectExplorer.model.file(checkpoint.owner).draft;
  return JSON.stringify(readPageSetup(parseDocument(current,{fragment:true})?.start??''))===JSON.stringify(readPageSetup(parseDocument(expected,{fragment:true})?.start??''));
}
function restoreRichSourceState(state,text) {
  mountDocumentFormulas(editor,()=>editor.view.updateState(state));
  documentAuthored=authoredStates.has(state);
  standaloneSourceHistory=sourceHistories.get(state)??standaloneSourceHistory;
  importedSource=text;
  importedSnapshot=JSON.stringify(editor.getJSON());
}
function restoreSourceCheckpoint(text,owner,expected,richState) {
  if(owner&&projectExplorer?.active&&owner!==projectExplorer.model.activeFileId){
    const current=projectExplorer.model.file(owner).draft;
    const next=current===expected?text:writePageSetup(current,readPageSetup(parseDocument(text,{fragment:true})?.start??''));
    projectExplorer.model.edit(owner,next);applyPageSetup();projectExplorer.changed();if(sourceView.hidden)editor.view.focus();return;
  }
  const selection=editor.state.selection;
  if(projectExplorer?.active)projectExplorer.model.edit(projectExplorer.model.activeFileId,text);
  load(text,false,true,{reconcile:true,richState});
  if(richState){
    // Recover the exact history plugin state for this source revision.
    restoreRichSourceState(richState,text);
    projection=sourceProjection(text,editor.getJSON());
  }
  sourceView.reset(text);
  // A saved EditorState already contains the selection for those exact
  // bytes. Offsets from the other side of the checkpoint may point at an
  // entirely different paragraph after a source insertion or deletion.
  if(!richState){
    const max=editor.state.doc.content.size;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(
      editor.state.doc.resolve(Math.min(selection.anchor,max)),editor.state.doc.resolve(Math.min(selection.head,max)))));
  }
  showProjectComposition();
  editor.commands.focus();
}
function matchesCheckpointDocument(checkpoint, doc, preamble, expected) {
  // A later edit can return to identical text without undoing the steps
  // between it and the source session. Replay those rich steps first.
  const saved=doc===checkpoint.afterDoc?checkpoint.afterState:checkpoint.beforeState;
  if(saved&&undoDepth(saved)!==undoDepth(editor.state))return false;
  if(!doc || documentParts.start!==preamble || !checkpointLayoutMatches(checkpoint,expected))return false;
  if(editor.state.doc===doc)return Boolean(checkpoint.owner||projectExplorer?.active)||source()===expected;
  // ProseMirror recreates an equivalent document when a rich edit is
  // redone. Require exact source before replaying a standalone checkpoint.
  return !checkpoint.owner && !projectExplorer?.active && editor.state.doc.eq(doc) && source()===expected;
}
function undoDocument() {
  if(sharedDocument)return sharedHistory('undo');
  if(sourceView.hidden&&!editor.view.composing)editor.view.domObserver.flush();
  const checkpoint=sourceModeCommits.at(-1);
  if(!sourceView.hidden&&!(checkpoint?.owner&&checkpoint.sourceText===sourceView.value)){sourceView.undo();sourceView.flush();return true;}
  if(checkpoint && matchesCheckpointDocument(checkpoint,checkpoint.afterDoc,checkpoint.afterPreamble,checkpoint.after)){
    if(checkpoint.afterState)checkpoint.afterState=captureStandaloneState();
    sourceModeCommits.pop();sourceModeRedos.push(checkpoint);
    restoreSourceCheckpoint(checkpoint.before,checkpoint.owner,checkpoint.after,checkpoint.beforeState);
    checkpoint.beforeDoc=editor.state.doc;checkpoint.beforePreamble=documentParts.start;
    syncUndoButtons();return true;
  }
  if(!sourceView.hidden){sourceView.undo();sourceView.flush();syncUndoButtons();return true;}
  const done=applyEditorHistory('undo',activeMath());syncUndoButtons();return done;
}
function redoDocument() {
  if(sharedDocument)return sharedHistory('redo');
  const checkpoint=sourceModeRedos.at(-1);
  if(!sourceView.hidden&&!(checkpoint?.owner&&checkpoint.sourceText===sourceView.value)){sourceView.redo();sourceView.flush();return true;}
  if(checkpoint && matchesCheckpointDocument(checkpoint,checkpoint.beforeDoc,checkpoint.beforePreamble,checkpoint.before)){
    if(checkpoint.beforeState)checkpoint.beforeState=captureStandaloneState();
    sourceModeRedos.pop();sourceModeCommits.push(checkpoint);
    restoreSourceCheckpoint(checkpoint.after,checkpoint.owner,checkpoint.before,checkpoint.afterState);
    checkpoint.afterDoc=editor.state.doc;checkpoint.afterPreamble=documentParts.start;
    syncUndoButtons();return true;
  }
  if(!sourceView.hidden){sourceView.redo();sourceView.flush();syncUndoButtons();return true;}
  const done=applyEditorHistory('redo',activeMath());syncUndoButtons();return done;
}
function applyEditorHistory(command,field) {
  if(!field)return editor.commands[command]();
  field.dispatchEvent(new Event('lineae-before-math-history'));
  try {
    const position=field.closest('[data-math-view]')?.getMathPosition?.();
    const run=command==='undo'?undoNoScroll:redoNoScroll;
    return run(editor.state,tr=>{
      // The outer text selection can be pages away from MathLive's caret.
      const local=Number.isInteger(position)&&tr.steps.every(step=>step.pos===position&&step.attr==='latex');
      editor.view.dispatch(local?tr:tr.scrollIntoView());
    });
  }
  finally {
    field.dispatchEvent(new Event('lineae-after-math-history'));
    if(!field.isConnected && document.activeElement===document.body)editor.view.focus();
  }
}
paper.addEventListener('focusin', () => { if (!sourceView.hidden && syncPending) sourceView.flush(); syncUndoButtons(); });
function splitSpacedParagraph(editor) {
  const {empty,$from}=editor.state.selection;
  if(!empty && !editor.view.composing && selectedParagraph(editor.state.selection)){
    // Removing the selected contents already leaves a paragraph. Splitting
    // that empty paragraph again would create a second, unintended line.
    const tr=editor.state.tr.deleteSelection();
    tr.setNodeAttribute($from.before(),'blankLine',true);
    editor.view.dispatch(closeHistory(tr).scrollIntoView());
    return true;
  }
  const supportedEngine=['xelatex','lualatex'].includes(activeEngine);
  if(!empty || !$from.depth || !['doc','projectRegion'].includes($from.node(-1).type.name) ||
     $from.parent.type.name!=='paragraph' || editor.view.composing ||
     (!supportedEngine&&!document.body.classList.contains('native-tex-rich-edit')) || $from.parentOffset!==0)return false;
  const previous=$from.before();
  return editor.chain().splitBlock().command(({tr})=>{
    // At the start of existing text the suffix moves right on every split.
    // Each empty left half needs its own TeX line, just as on an empty page.
    const line=tr.doc.nodeAt(previous);
    if(!line.attrs.blankLine)tr.setNodeAttribute(previous,'blankLine',true);
    tr.setSelection(TextSelection.create(tr.doc,previous+line.nodeSize+1));
    return true;
  }).run();
}

// Limit standalone writeback to text edits within one top-level paragraph.
function standaloneParagraphEdit(tr) {
  if (!sourceView.hidden || projectExplorer?.active || importedSource===null) return -1;
  const {before,doc}=tr;
  if (!before.sameMarkup(doc) || before.childCount!==doc.childCount) return -1;
  const start=before.content.findDiffStart(doc.content);
  if (start===null) return -1;
  const end=before.content.findDiffEnd(doc.content);
  const a=before.resolve(start), b=doc.resolve(start);
  if (a.depth!==1 || b.depth!==1 || !['paragraph','heading'].includes(a.parent.type.name) || !a.parent.sameMarkup(b.parent)) return -1;
  // Identical runs can make the diff endpoints overlap on insertion/deletion.
  const oldEnd=Math.max(start,end.a), newEnd=Math.max(start,end.b);
  // Introducing a new formatting mark is an authoring command (for example,
  // creating a new box), with its own package-generation behavior.
  if(!a.sameParent(before.resolve(oldEnd))||!b.sameParent(doc.resolve(newEnd)))return -1;
  const removed=a.parent.content.cut(a.parentOffset,oldEnd-a.start()).content;
  const inserted=b.parent.content.cut(b.parentOffset,newEnd-b.start()).content;
  const priorRuns=a.parent.content.content;
  const safeNewMark=mark=>mark.type.name==='textStyle'&&
    (/^#[\da-f]{6}$/i.test(mark.attrs?.color??'')||/^#[\da-f]{6}$/i.test(mark.attrs?.backgroundColor??''));
  if(a.parent.textContent===b.parent.textContent &&
     ![...removed,...inserted].some(node=>node.type.name==='hardBreak') &&
     ![...inserted].some(node=>node.marks?.some(safeNewMark)))return -1;
  const inline = removed.every(node=>node.isText||['math','hardBreak'].includes(node.type.name)) &&
    inserted.every(node=>['math','hardBreak'].includes(node.type.name)||(node.isText &&
      (!node.marks.length || priorRuns.some(run=>run.sameMarkup(node)) ||
        node.marks.every(mark=>['breakableWord','typedSpace'].includes(mark.type.name)||safeNewMark(mark)))));
  return inline ? a.index(0) : -1;
}
let writebackNotice;
function refuseStandaloneWriteback(reason) {
  const status=document.querySelector('#status');
  if(!status.querySelector('.file-conflict-actions')){
    writebackNotice=reason;
    showStatusNotice(status,writebackNotice);
  }
  return false;
}
// A browser selection may cross contenteditable=false nodes. A replacement
// must not silently consume a command that can only be changed in Source.
function removesSourceAtom(tr){
  const atoms=[];
  const collect=node=>{
    if(node.type.name!=='rawInline' && node.type.name!=='raw')return;
    if(tr.getMeta('lineae-columns') && isColumnBreakSource(node.attrs.source))return;
    atoms.push(node.attrs.source);
  };
  for(const [i,step] of tr.steps.entries()){
    if(!step.slice||step.from===step.to||step.gapFrom!==undefined)continue;
    tr.docs[i].nodesBetween(step.from,step.to,collect);
    if(!atoms.length)continue;
    const removed=atoms.splice(0);
    step.slice.content.descendants(collect);
    if(removed.some((source,index)=>source!==atoms[index]))return true;
    atoms.length=0;
  }
  return false;
}
function clearWritebackNotice() {
  if(!writebackNotice)return;
  const status=document.querySelector('#status');
  if(status.textContent===writebackNotice)status.hidden=true;
  writebackNotice=null;
}
const nativeParagraphTransitions=new NativeTransitionHistory();
let standaloneSourceHistory=new StandaloneSourceHistory();
function dispatchNativeProjectChange(state,tr,project,drafts) {
  const composition=projectDocument.verify(project,tr.doc,drafts);
  if(!composition)return false;
  const before={doc:state.doc,drafts:new Map([...drafts.keys()].map(id=>[id,project.file(id).draft]))};
  tr.setMeta('nativeProjectDraft',{project,composition,drafts});
  editor.view.dispatch(closeHistory(tr));
  if(!editor.state.doc.eq(tr.doc))return false;
  projectDocument.record(project,{before,after:{doc:tr.doc,drafts}});
  return true;
}
function dispatchNativeParagraphChange(state,tr,source,draft,change,nextProjection) {
  tr.setMeta('standaloneParagraph',{draft,changes:[change],projection:nextProjection});
  editor.view.dispatch(closeHistory(tr));
  if(editor.state.doc===state.doc)return false;
  nativeParagraphTransitions.record({change,
    before:{source,snapshot:JSON.stringify(state.doc.toJSON())},
    after:{source:draft,snapshot:importedSnapshot}});
  return true;
}
function prepareNativeParagraphHistory(transaction) {
  if(!isHistoryTransaction(transaction)||!nativeParagraphTransitions.length)return false;
  const before=JSON.stringify(transaction.before.toJSON()),after=JSON.stringify(transaction.doc.toJSON());
  const found=nativeParagraphTransitions.find(before,after,importedSource);
  if(!found)return false;
  const nextProjection=sourceProjection(found.nextSource,transaction.doc.toJSON(),{fragment:projectFileKind==='tex'});
  if(!nextProjection)return false;
  transaction.setMeta('standaloneParagraph',{draft:found.nextSource,changes:[found.patch],projection:nextProjection});
  return true;
}
const sourceWriteback=new Plugin({
  state: {
    init:()=>false,
    apply:(tr,previous)=>tr.getMeta('appendedTransaction')
      ? tr.getMeta('typingTail')??previous
      : tr.getMeta('standaloneParagraph')??Boolean(tr.getMeta('nativeProjectDraft')||tr.getMeta('projectRevision')),
  },
  props: {handleKeyDown(view,event) {
    if (sourceView.hidden || event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey) return false;
    if (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y') {
      event.preventDefault();
      if (event.key.toLowerCase() === 'y' || event.shiftKey) sourceView.redo(); else sourceView.undo();
      sourceView.flush(); return true;
    }
    return false;
  }},
  // Appended steps participate in the same undo event without moving the
  // typing group's adjacency from the edited occurrence to its mirror.
  appendTransaction(transactions,_before,state) {
    const revision=transactions[0].getMeta('projectRevision');
    if(!revision?.mirror||state.doc!==revision.mirror.before)return null;
    const tr=state.tr;
    for(const step of revision.mirror.steps)tr.step(step);
    if(state.storedMarks)tr.setStoredMarks(state.storedMarks);
    return tr;
  },
  filterTransaction(transaction,state) {
    if (!transaction.docChanged || syncApplying) return true;
    // A plugin may append transactions before Tiptap emits the original update.
    // Its extra document changes have no authority over the approved source range.
    if(state!==editor.state && this.getState(state) && !transaction.doc.eq(state.doc)){
      const prepared=this.getState(state),next=transaction.doc;
      // PaperBehavior appends a single empty caret stop after a terminal
      // display or table. It has no TeX bytes, but must own the next key.
      if(prepared.projection && ['mathBlock','table'].includes(state.doc.lastChild?.type.name) &&
         next.lastChild?.eq(state.schema.nodes.paragraph.create()) &&
         next.cut(0,state.doc.content.size).eq(state.doc) && next.childCount===state.doc.childCount+1){
        const mapped=sourceProjection(prepared.draft,next.toJSON(),{fragment:projectFileKind==='tex'});
        if(mapped){
          transaction.setMeta('typingTail',{...prepared,projection:mapped,doc:next});
          return true;
        }
      }
      return refuseStandaloneWriteback(t('附加操作超出可编辑范围。','The additional change crosses a protected range.'));
    }
    // Source-mode edits debounce their preview re-import. A rich edit inside
    // that window was built against a stale document: flush the pending
    // source so the editor reloads the current bytes, then refuse this one.
    // The next attempt patches cleanly instead of drifting into a rebuild.
    if(syncPending&&!sourceView.hidden){
      sourceView.flush();
      if(syncPending)sourceView.error(t('源码有待应用的修改，已尝试刷新预览；请重新执行此操作','Source changes are pending. The preview was refreshed; please repeat the action.'));
      return false;
    }
    if(sourceView.hidden&&!documentAuthored&&!transaction.getMeta('standaloneParagraph')&&
       !transaction.getMeta('nativeProjectDraft')&&!isHistoryTransaction(transaction)&&removesSourceAtom(transaction))
      return refuseStandaloneWriteback(t('选区包含只读命令，未删除任何内容。','The selection contains a read-only command. Nothing was deleted.'));
    if(projectDocument.composition){
      const project=projectExplorer.model;
      const verified=transaction.getMeta('nativeProjectDraft');
      if(verified)return transaction.before===state.doc&&verified.project===project;
      if(isHistoryTransaction(transaction)){
        const restored=projectDocument.restore(project,transaction);
        if(restored){
          transaction.setMeta('nativeProjectDraft',{...restored,project});
          return true;
        }
      }
      const valid=projectDocument.prepare(project,transaction);
      if(valid && transaction.before.attrs.layoutPreamble===transaction.doc.attrs.layoutPreamble){
        transaction.setMeta('projectRevision',{...valid,depth:undoDepth(state)});
      }
      if(!valid)sourceView.error(t('请在对应文件的源码中修改此结构','Edit this structure in its source file'));
      return !!valid;
    }
    // Title/layout commands can publish an exact TeX snapshot even for a
    // blank sheet. That cache does not turn it into an imported document.
    if(documentAuthored && sourceView.hidden && !projectExplorer?.active && !transaction.getMeta('standaloneParagraph'))
      return !syncPending && transaction.before===state.doc;
    if(!sharedDocument && sourceView.hidden && !projectExplorer?.active && importedSource!==null && !syncPending && state===editor.state) {
      const depth=undoDepth(state);
      transaction.setMeta('standaloneHistoryOrigin',{depth,source:importedSource,snapshot:importedSnapshot,
        editOrigin:projection?.text===importedSource?projection.editOrigin:undefined});
      if(isHistoryTransaction(transaction)){
        const history=state.plugins.find(plugin=>plugin.key.startsWith('history$'));
        const redo=history && transaction.getMeta(history)?.redo;
        if(typeof redo==='boolean' && standaloneSourceHistory.matches(depth+(redo?1:-1),transaction.doc))return true;
      }
    }
    const verified=transaction.getMeta('standaloneParagraph');
    if(verified)return !syncPending&&transaction.before===state.doc&&verified.projection?.text===verified.draft;
    if(sourceView.hidden&&prepareNativeParagraphHistory(transaction))return true;
    // A new, unsaved sheet has no authored ranges. Preamble-only changes
    // are owned by the layout and metadata handlers below.
    if(transaction.before.content.eq(transaction.doc.content))return true;
    const standalone=sourceView.hidden&&!projectExplorer?.active;
    const text=sourceView.hidden?importedSource:sourceView.value;
    if(text===null)return standalone;
    if(syncPending || transaction.before!==state.doc)return refuseStandaloneWriteback(t('文档已更新，请重新执行操作。','The document changed. Repeat the action.'));

    const before=transaction.before.toJSON(),after=transaction.doc.toJSON();
    const snapshot=JSON.stringify(before);
    const index=standaloneParagraphEdit(transaction);
    // A settings change can replace the preamble between two keystrokes.
    // Never reuse ranges from the previous version of the file.
    const base=projection?.text===text ? projection :
      sourceProjection(text,before,{fragment:projectFileKind==='tex'});
    if(standalone && snapshot!==importedSnapshot &&
       (!importedSnapshot || JSON.stringify(JSON.parse(importedSnapshot).content)!==JSON.stringify(before.content))){
      const reconciled=index>=0 && standaloneParagraphDraft(text,projection,importedSnapshot,before,after,index,transaction);
      if(!reconciled?.projection)return refuseStandaloneWriteback(t('文档已更新，请重新执行操作。','The document changed. Repeat the action.'));
      transaction.setMeta('standaloneParagraph',reconciled);
      return true;
    }
    const prepared=prepareSourceTransaction(base,after,{
      transaction,fragment:projectFileKind==='tex',paragraph:index,snapshot,
    });
    if(!prepared)return refuseStandaloneWriteback(t('无法确定修改范围，已保留原文。','The edit range is ambiguous. The original text was kept.'));
    // Authoring a new wrapper can require a package. Resolve only the
    // changed content, without regenerating the document or its title.
    if(standalone && transaction.getMeta('lineae-insert-image')){
      const dependency=nativePackagePatch(text,'\\includegraphics');
      if(dependency===false)return refuseStandaloneWriteback(t('请在源码中检查导言区的宏包设置。','Check the package declarations in Source.'));
      if(dependency){
        prepared.changes.unshift(dependency);
        prepared.draft=prepared.draft.slice(0,dependency.from)+dependency.insert+prepared.draft.slice(dependency.to);
        prepared.projection=sourceProjection(prepared.draft,after,{fragment:projectFileKind==='tex'});
        if(!prepared.projection)return refuseStandaloneWriteback(t('请在源码中检查导言区的宏包设置。','Check the package declarations in Source.'));
      }
    }else if(standalone && !isHistoryTransaction(transaction) &&
       ((index<0 && prepared.changes.some(c=>c.insert.includes('\\'))) ||
        prepared.changes.some(c=>/\\(?:sethlcolor|hl|definecolor)\b/.test(c.insert)))){
      const from=transaction.before.content.findDiffStart(transaction.doc.content);
      const to=transaction.before.content.findDiffEnd(transaction.doc.content).b;
      const changed=[];
      if(to>from)transaction.doc.nodesBetween(from,to,node=>{
        if(node.type.name!=='raw')changed.push(serialize(node.toJSON()));
        return false;
      });
      const preamble=exportPreamble(documentParts,changed.join(''),{chineseTypesetting:true});
      if(preamble!==documentParts.start && prepared.draft.startsWith(documentParts.start)){
        prepared.changes.unshift(...textPatch(documentParts.start,preamble));
        prepared.draft=preamble+prepared.draft.slice(documentParts.start.length);
        prepared.projection=sourceProjection(prepared.draft,after,{fragment:projectFileKind==='tex'});
        if(!prepared.projection)return refuseStandaloneWriteback(t('请在源码中检查导言区的宏包设置。','Check the package declarations in Source.'));
      }
    }
    transaction.setMeta('standaloneParagraph',prepared);
    return true;
  },
});
editor.registerPlugin(sourceWriteback);
editor.on('update', ({transaction}) => {
  // A filtered transaction can still emit an update without changing the document.
  if (syncApplying || editor.state.doc===transaction.before) return;
  // A fresh document edit forks history, including any undone source
  // sessions. A selection change or history playback never creates a fork.
  if(sourceModeRedos.length&&sourceView.hidden&&!projectExplorer?.active&&!sharedDocument&&
      transaction.docChanged&&transaction.getMeta('addToHistory')!==false&&!isHistoryTransaction(transaction)){
    sourceModeRedos=[];
    syncUndoButtons();
  }
  clearWritebackNotice();
  const revision=transaction.getMeta('projectRevision');
  const approved=revision??transaction.getMeta('nativeProjectDraft');
  if(approved&&editor.state.doc.eq(revision?.doc??transaction.doc)){
    const {project,composition,drafts}=approved;
    if(revision&&!isHistoryTransaction(transaction)&&transaction.getMeta('addToHistory')!==false){
      const before={doc:transaction.before,drafts:new Map([...drafts.keys()].map(id=>[id,project.file(id).draft]))};
      projectDocument.record(project,{before,after:{doc:editor.state.doc,drafts},grouped:revision.depth===undoDepth(editor.state)});
    }
    project.editDrafts(drafts);
    if(revision)projectDocument.composition=composition;
    else projectDocument.hydrate(composition,editor.getJSON());
    const root=composition.sources.get(composition.rootId);
    if(transaction.doc.attrs.layoutPreamble!==transaction.before.attrs.layoutPreamble){
      documentParts=parseDocument(root,{fragment:true});
      pageSetup=readPageSetup(documentParts.start);applyPageSetup();renderMeta();
      if(headerFooterPanel?.active&&isHistoryTransaction(transaction))headerFooterPanel.refresh();
    }
    sourceView.reset(root);
    projectExplorer.changed();
    return;
  }
  const tail=sourceWriteback.getState(editor.state);
  const finalDoc=tail?.doc??transaction.doc;
  let paragraph=tail?.doc?tail:transaction.getMeta('standaloneParagraph');
  const origin=transaction.getMeta('standaloneHistoryOrigin');
  if(origin && editor.state.doc.eq(finalDoc)){
    const restored=standaloneSourceHistory.transition(origin,transaction.before,finalDoc,
      undoDepth(editor.state),isHistoryTransaction(transaction));
    if(restored!==undefined){
      const restoredDoc=finalDoc.toJSON();
      const editOrigin=standaloneSourceHistory.editOrigin(undoDepth(editor.state),finalDoc);
      let next=sourceProjection(restored,restoredDoc,{fragment:projectFileKind==='tex'});
      // Identical space-only lines can hide which one was typed. Recover its
      // source position through the verified edit that produced this draft.
      if(!next && editOrigin?.index>=0){
        const before=JSON.parse(editOrigin.snapshot);
        const replay=standaloneParagraphDraft(editOrigin.text,null,editOrigin.snapshot,before,restoredDoc,editOrigin.index);
        if(replay?.draft===restored)next=replay.projection;
      }
      if(next)next.editOrigin=editOrigin;
      paragraph={draft:restored,changes:textPatch(importedSource,restored),projection:next};
    }
  }
  if (paragraph && editor.state.doc.eq(finalDoc)) {
    const editedParts=activeEngine==='xelatex'&&projection?.text===importedSource&&
      replacePlainDocumentText(documentParts,paragraph.changes);
    if(sourceView.value===importedSource || !sourceView.hidden)sourceView.applyChanges(paragraph.changes);
    importedSource=paragraph.draft;
    importedSnapshot=JSON.stringify(editor.getJSON());
    verifiedRichSource={doc:editor.state.doc,text:importedSource};
    const previousPreamble=documentParts.start;
    documentParts=editedParts||parseDocument(importedSource,{fragment:projectFileKind==='tex'});
    projection=paragraph.projection;
    if(projectExplorer?.active)projectExplorer.changed();
    if(!sourceView.hidden)sourceView.error('');
    const bodyTitleChanged=transaction.steps.some((step,index)=>{
      const before=transaction.docs[index], position=step.from;
      if(!Number.isInteger(position)||position<0||position>=before.content.size)return false;
      const node=before.nodeAt(position);
      return node?.type.name==='layoutCommand'&&/^\\(?:title|author|date)(?![A-Za-z@])/.test(node.attrs.command);
    });
    if(bodyTitleChanged||documentParts.start!==previousPreamble){
      renderMeta();
      if(transaction.doc.attrs.layoutPreamble!==transaction.before.attrs.layoutPreamble){
        pageSetup=readPageSetup(documentParts.start);applyPageSetup();
        if(headerFooterPanel?.active&&isHistoryTransaction(transaction))headerFooterPanel.refresh();
      }
      typesetPagination?.setMaketitle(/\\maketitle\b/.test(documentParts.blocks.join('\n')));
    }
    return;
  }
  if(projectDocument.composition){
    const updates=projectDocument.changes(editor.getJSON());
    if(updates){
      const rootId=projectDocument.composition.rootId;
      const original=projectDocument.composition.sources.get(rootId);
      const oldPreamble=parseDocument(original,{fragment:true})?.start??'';
      const storedLayout=editor.state.doc.attrs.layoutPreamble;
      const preamble=layoutTransactionPreamble(documentParts.start,transaction.before.attrs.layoutPreamble,storedLayout,activeEngine);
      if(typeof preamble==='string' && preamble!==oldPreamble){
        const updated=updates.get(rootId);
        // The draft the update was computed from may have drifted (e.g. an
        // out-of-band edit); the splice is refused instead of corrupting text.
        if(updated!==undefined)updates.set(rootId,splicePreamble(updated,oldPreamble,preamble));
      }
      if(typeof preamble==='string' && preamble!==documentParts.start){
        documentParts.start=preamble;pageSetup=readPageSetup(preamble);applyPageSetup();
      }
      projectExplorer.model.editDrafts(updates);
      projectDocument.rebase(currentNativeProjectComposition(),editor.getJSON());
      const text=updates.get(projectDocument.composition.rootId);
      if(text!==undefined)sourceView.reset(text);
      projectExplorer.changed();
    }
    return;
  }
  const storedLayout=editor.state.doc.attrs.layoutPreamble;
  if(documentAuthored && sourceView.hidden && !projectExplorer?.active){
    // ProseMirror owns both content and history here, including metadata
    // undo. The normal exporter derives packages and explicit paragraph breaks.
    importedSource=importedSnapshot=projection=verifiedRichSource=null;
    if(typeof storedLayout==='string' && storedLayout!==transaction.before.attrs.layoutPreamble &&
       storedLayout!==documentParts.start){
      documentParts.start=storedLayout;
      documentParts=parseDocument(source())??documentParts;
      pageSetup=readPageSetup(storedLayout);
      renderMeta();
      applyPageSetup();
    }
    return;
  }
  const preamble=layoutTransactionPreamble(documentParts.start,transaction.before.attrs.layoutPreamble,storedLayout,activeEngine);
  if (typeof preamble==='string' && preamble!==documentParts.start) {
    const previous=documentParts.start;
    documentParts.start=preamble;
    if(importedSource?.startsWith(previous))importedSource=preamble+importedSource.slice(previous.length);
    if(sharedDocument||projectExplorer?.active||!sourceView.hidden){
      const old=sourceView.value;
      if(old.startsWith(previous))sourceView.applyChanges([{from:0,to:previous.length,insert:preamble}]);
    }
    pageSetup=readPageSetup(preamble);applyPageSetup();projectExplorer?.changed();
  }
  if(importedSource!==null && transaction.before.content.eq(editor.state.doc.content) &&
     importedSnapshot===JSON.stringify(transaction.before.toJSON())){
    importedSnapshot=JSON.stringify(editor.getJSON());
    if(projection?.text!==importedSource)
      projection=sourceProjection(importedSource,editor.getJSON(),{fragment:projectFileKind==='tex'});
  }
});
let documentParts=parseDocument(DEFAULT_DOCUMENT_SOURCE);
let currentEnvironmentDefinitions=null;
let pageSetup=readPageSetup(documentParts.start);
let typesetPagination;
let headerFooterPanel;
let homeRibbon;
let imagePanel;
let imageSelection = null;
let pagePaper,pageOrientation,pageMarginPreset,pageMarginTop,pageMarginRight,pageMarginBottom,pageMarginLeft,layoutColumns,layoutLocalColumns;
const columnLengths=new Map();
function applyFurnitureState(state){
  if(sourceView.hidden){
    updateNativeLayout(preamble=>writePageFurniture(preamble,state,activeEngine));
    return;
  }
  const preamble=parseDocument(sourceView.value,{fragment:true})?.start;
  if(!preamble)return;
  const after=writePageFurniture(preamble,state,activeEngine);
  if(after===preamble)return;
  sourceView.applyChanges([{from:0,to:preamble.length,insert:after}]);
  sourceView.flush();
}
function updateImageSpacing(spacing){
  const before=documentParts.start;
  const after=writeImageSpacing(before,spacing);
  if(after===before)return;
  if(sharedDocument||!sourceView.hidden){
    const current=sourceView.value;
    const preamble=parseDocument(current,{fragment:true})?.start??'';
    sourceView.applyChanges([{from:0,to:preamble.length,insert:after}]);
    sourceView.flush();
  }
  documentParts.start=after;
  if(importedSource?.startsWith(before))importedSource=after+importedSource.slice(before.length);
  applyPageSetup();
  projectExplorer?.changed();
}
function tikzMacroNames(source) {
  const names = new Set();
  const pattern = /\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|NewDocumentCommand|RenewDocumentCommand|ProvideDocumentCommand|DeclareDocumentCommand|def|gdef|edef|xdef)\*?\s*\{?\s*\\([A-Za-z@]+)/g;
  for (const match of source.matchAll(pattern)) names.add(match[1]);
  for (const match of source.matchAll(/\\(?:newenvironment|renewenvironment)\s*\{([^{}]+)\}/g)) names.add(match[1]);
  return names;
}

function applyTikzPreamble(after) {
  const before = documentParts.start;
  if (after === before) return;
  if (sharedDocument||!sourceView.hidden) {
    const current = sourceView.value;
    const preamble = parseDocument(current, { fragment: true })?.start ?? '';
    sourceView.applyChanges([{ from: 0, to: preamble.length, insert: after }]);
    sourceView.flush();
  }
  documentParts.start = after;
  if (importedSource?.startsWith(before)) importedSource = after + importedSource.slice(before.length);
  if (editor.state.doc.attrs.layoutPreamble !== after) {
    editor.view.dispatch(closeHistory(editor.state.tr).setDocAttribute('layoutPreamble', after));
  }
  pageSetup = readPageSetup(documentParts.start);
  applyPageSetup();
  projectExplorer?.changed();
}

function betaDrawingTarget(){
  if(!desktopFolio?.active)return;
  if(!desktopFolio.state?.xe)return desktopFolio.command('drawing');
  const target=desktopFolio.command('drawingTarget');
  if(target)return {before:target.preamble,insert:(body,addition,circuit)=>
    desktopFolio.state?.xe&&desktopFolio.command('drawing',{target,body,addition,pkg:circuit?'circuitikz':'tikz'})};
}

function editBetaDrawing({body,before,replace}){
  const stale=t('文档已更新，请重新打开图形。','The document changed. Reopen the drawing.');
  const initialLibraries=tikzStagingFromPreamble(before).replace(/\r\n?/g,'\n');
  const studio=()=>openTikzStudio({initialBody:body,initialLibraries,onInsert:payload=>{
    // The library pane is a projection. It may append declarations, never
    // overwrite the document's interleaved preamble or comments.
    if(!payload.declarations.startsWith(initialLibraries))
      return {error:t('请在源码中更改已有的导言区设置。','Edit existing preamble settings in Source.')};
    const extra=payload.declarations.slice(initialLibraries.length);
    if(!payload.body)return {error:t('请保留图形内容。','Keep the drawing body.')};
    return replace(payload.body,tikzPreambleAddition(before,extra))?{ok:true}:{error:stale};
  }});
  if(tikzLooksCircuit(body)){
    const tikz=new TikzEditor();
    tikz.open(code=>{
      if(tikz.baseline===undefined||!code)return;
      if(!replace(code))refuseStandaloneWriteback(stale);
    },body,studio);
  }else studio();
  return true;
}

function insertTikzStudioBlock({ macros = [], declarations = '', body = '' } = {},nativeDocument=null,drawing=null) {
  const failed=()=>({error:t('未能插入图形，请核对正文光标和源码。','The drawing could not be inserted. Check the document caret and source.')});
  if(nativeDocument&&editor.state.doc!==nativeDocument)return failed();
  body = body
    .replace(/^\s*\\documentclass(?:\[[^\]]*\])?\{[^{}]+\}[^\n]*(?:\r?\n|$)/m, '')
    .replace(/^\s*\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{[^{}]*\}[^\n]*(?:\r?\n|$)/gm, '')
    .replace(/\\begin\{document\}/g, '')
    .replace(/\\end\{document\}/g, '')
    .trim();
  const rootId=projectDocument.composition?.rootId;
  const root=nativeDocument&&rootId?projectExplorer.model.file(rootId).draft:null;
  const before=drawing?.before??(root?parseDocument(root,{fragment:true}).start:documentParts.start);
  const existingMacros = tikzMacroNames(before);
  const seen = new Set();
  const duplicates = [];
  for (const macro of macros) {
    if (existingMacros.has(macro.name) || seen.has(macro.name)) duplicates.push(macro.name);
    seen.add(macro.name);
  }
  if (duplicates.length) return { duplicates: [...new Set(duplicates)] };

  const staged = declarations
    .replace(/^\s*\\documentclass(?:\[[^\]]*\])?\{[^{}]+\}[^\n]*(?:\r?\n|$)/gm, '')
    .replace(/\\begin\{document\}/g, '')
    .replace(/\\end\{document\}/g, '');
  const addition = tikzPreambleAddition(before, staged);
  if(drawing)return drawing.insert(body,addition)?{ok:true}:failed();
  if(desktopFolio?.active)return failed();
  if (nativeDocument) {
    return insertNativeDrawing(body, addition ? [addition] : []) ? {ok:true} : failed();
  }
  const beginAt = before.lastIndexOf('\\begin{document}');
  if (beginAt >= 0 && addition) {
    applyTikzPreamble(before.slice(0, beginAt) + addition + eolAt(before, beginAt) + before.slice(beginAt));
  } else if (beginAt < 0 && addition) {
    body = addition + '\n' + body;
  }
  if (body.trim()) {
    if(isInTable(editor.state)){
      const {table,left,right}=selectedRect(editor.state);
      if(right===left+1&&paragraphColumnWidths(table.attrs.columns))body=fitCellTikz(body);
    }
    editor.chain().focus().insertContent({
      type: 'documentImage', attrs: { tikzSource: body.trim(), tikzEditor: 'general', centered: true, align: 'center' },
    }).run();
  }
  return { ok: true };
}

function updateGlobalColumns(count){
  if(sourceView.hidden&&nativeWorkspaceRequested()){
    updateNativeLayout(preamble=>writeGlobalColumns(preamble,count));
    return;
  }
  const before=documentParts.start;
  const after=writeGlobalColumns(before,count,activeEngine);
  if(after===before)return;
  if(sharedDocument||!sourceView.hidden){
    const current=sourceView.value;
    const preamble=parseDocument(current,{fragment:true})?.start??'';
    sourceView.applyChanges([{from:0,to:preamble.length,insert:after}]);
    sourceView.flush();
  }
  documentParts.start=after;
  if(importedSource?.startsWith(before))importedSource=after+importedSource.slice(before.length);
  applyPageSetup();
}
function updateNativeLayout(transform){
  const composition=projectDocument.composition,project=projectExplorer?.model;
  if(projectFileKind==='tex'&&project&&project.activeFileId!==project.mainFileId){
    updateDetachedProjectLayout(project,transform);
    return;
  }
  const root=composition?.rootId;
  const before=root?project.file(root).draft:source();
  const fragment=projectFileKind==='tex';
  const parsed=parseDocument(before,{fragment});
  if(!parsed?.start)return;
  const preamble=transform(parsed.start);
  const [change]=textPatch(parsed.start,preamble);
  if(!change)return;
  const {state}=editor,tr=state.tr.setDocAttribute('layoutPreamble',preamble);
  const furniture=readPageFurniture(preamble);
  if(JSON.stringify(state.doc.attrs.pageFurniture)!==JSON.stringify(furniture))tr.setDocAttribute('pageFurniture',furniture);
  const draft=preamble+before.slice(parsed.start.length);
  if(root){
    dispatchNativeProjectChange(state,tr,project,new Map([[root,draft]]));
    return;
  }
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment});
  if(projected)dispatchNativeParagraphChange(state,tr,before,draft,change,projected);
}
let renderedGraphics;
function resolveRenderedGraphic(reference,preamble) {
  if(!preamble?.includes('\\graphicspath') || !isUnicodeLatex(activeEngine))
    return resolveGraphicsAsset(reference);
  const project=projectExplorer?.model;
  // The composed main document and its inclusions share a compilation
  // directory. A detached editor view can have a different compiler entry.
  if(project&&project.activeFileId!==project.mainFileId)return resolveGraphicsAsset(reference);
  const ownerPath=project?.file(project.mainFileId)?.path??null,engine=activeEngine;
  if(renderedGraphics?.preamble!==preamble || renderedGraphics?.engine!==engine || renderedGraphics?.ownerPath!==ownerPath)
    renderedGraphics={preamble,engine,ownerPath,config:graphicsReferenceConfiguration(preamble,{ownerPath,engine})};
  const {config}=renderedGraphics;
  if(!config.graphicspath?.length || !config.supported || config.extensionsDynamic || config.rulesDynamic)
    return resolveGraphicsAsset(reference);
  const asset=resolveGraphicsAsset(reference,{ownerPath,config,
    hasProjectAsset:project && (path=>{
      const file=project.files.get(path);
      return Boolean(file && !file.missing);
    }),
  });
  // A declared rule can require a different input file or a conversion.
  return asset.path && (asset.status!=='resolved' || asset.rule?.driverDefault===false)
    ? {...asset,file:null} : asset;
}

function applyPageSetup(){
  const context=projectFileKind==='tex'?projectPageContext(projectExplorer?.model,documentParts.start,activeEngine):{preamble:documentParts.start};
  const layoutPreamble=context.preamble;
  if(context.status)documentPage.dataset.projectLayoutContext=context.status;
  else delete documentPage.dataset.projectLayoutContext;
  if(layoutPreamble!==documentParts.start||isUnicodeLatex(activeEngine))
    pageSetup=readPageSetup(layoutPreamble,activeEngine);
  documentPage.dataset.indentFirst=String(new RegExp("\\\\usepackage(?:\\[[^\\]]*\\])?\\{[^}]*\\bindentfirst\\b[^}]*\\}").test(layoutPreamble));
  const imageSpacing=readImageSpacing(layoutPreamble);
  const spacingCss=value=>String(value??'').match(/-?\d+(?:\.\d+)?(?:pt|mm|cm|in)/)?.[0]??'0pt';
  documentPage.style.setProperty('--image-textfloatsep',spacingCss(imageSpacing.textfloatsep));
  documentPage.style.setProperty('--image-intextsep',spacingCss(imageSpacing.intextsep));
  documentPage.style.setProperty('--image-floatsep',spacingCss(imageSpacing.floatsep));
  const columnsep=texLengthToPx(imageSpacing.columnsep);
  documentPage.style.setProperty('--image-columnsep',columnsep===null?spacingCss(imageSpacing.columnsep):columnsep+'px');
  imagePanel?.setSpacing?.(imageSpacing);
  const globalColumns=readGlobalColumns(layoutPreamble,activeEngine);
  documentPage.dataset.globalColumns=String(globalColumns);
  const chinese=resolveChineseProfile({preamble:layoutPreamble});
  const captionConfig=setDocumentCaptionConfiguration(layoutPreamble);
  documentPage.dataset.ctexEnabled=String(chinese.enabled);
  documentPage.dataset.ctexScheme=chinese.scheme;
  documentPage.dataset.captionLanguage=chinese.scheme==='chinese'?'zh':'en';
  documentPage.dataset.figureName=chinese.names.figurename;
  documentPage.dataset.tableName=chinese.names.tablename;
  for(const label of documentPage.querySelectorAll('.table-caption-label,.document-image > figcaption > .document-caption-label')){
    const figureCaption=label.closest('figcaption');
    const name=figureCaption?chinese.names.figurename:chinese.names.tablename;
    if(label.dataset.captionName!==name)label.dataset.captionName=name;
    if(figureCaption&&figureCaption.dataset.captionName!==name)figureCaption.dataset.captionName=name;
  }
  for(const caption of documentPage.querySelectorAll(
    '.document-image:not([data-subfigure="true"]) > figcaption,.table-caption-widget,.document-subfigures-caption'))
    applyCaptionConfiguration(caption,captionConfig,
      {kind:caption.matches('.table-caption-widget')?'table':'figure'});
  documentPage.dataset.abstractName=chinese.names.abstractname;
  documentPage.dataset.proofName=chinese.names.proofname;
  documentPage.dataset.contentsName=chinese.names.contentsname;
  documentPage.dataset.listFigureName=chinese.names.listfigurename;
  documentPage.dataset.listTableName=chinese.names.listtablename;
  documentPage.dataset.indexName=chinese.names.indexname;
  documentPage.dataset.bibName=chinese.names.bibname;
  documentPage.dataset.refName=chinese.names.refname;
  documentPage.dataset.appendixName=chinese.names.appendixname;
  documentPage.dataset.partNameFirst=chinese.part.first;
  documentPage.dataset.partNameLast=chinese.part.last;
  documentPage.dataset.chapterNameFirst=chinese.chapter.first;
  documentPage.dataset.chapterNameLast=chinese.chapter.last;
  if(layoutColumns)layoutColumns.value=String(globalColumns);
  if(columnLengths.size){
    const {px}=readMulticolumnConfiguration(layoutPreamble);
    for(const [name,input] of columnLengths){
      if(input!==document.activeElement)input.value=String(Math.round(px[name]*72.27/96*100)/100);
    }
  }
  const metrics=pageMetrics(pageSetup);
  documentPage.style.setProperty('--page-width',metrics.width);
  documentPage.style.setProperty('--page-height',metrics.height);
  documentPage.style.setProperty('--page-margin-top',metrics.margins.top);
  documentPage.style.setProperty('--page-margin-right',metrics.margins.right);
  documentPage.style.setProperty('--page-margin-bottom',metrics.margins.bottom);
  documentPage.style.setProperty('--page-margin-left',metrics.margins.left);
  nativeTexPreview?.syncPaperMargins?.();
  scheduleEngine();
  typesetPagination?.update(layoutPreamble, (documentParts.blocks??[]).join('\n'));
  typesetPagination?.setMaketitle(/\\maketitle\b/.test((documentParts.blocks??[]).join('\n')));
  if(headerFooterPanel && !headerFooterPanel.active)headerFooterPanel.refresh();
  if(pagePaper){
    pagePaper.querySelector('option[data-imported-paper]')?.remove();
    if(!Array.from(pagePaper.options).some(option=>option.value===pageSetup.paper)){
      const imported=new Option(metrics.width+' × '+metrics.height,pageSetup.paper);
      imported.dataset.importedPaper='';
      imported.disabled=true;
      pagePaper.append(imported);
    }
    pagePaper.value=pageSetup.paper;
    pageOrientation.value=pageSetup.orientation;
    pageMarginTop.value=pageSetup.margins.top;
    pageMarginRight.value=pageSetup.margins.right;
    pageMarginBottom.value=pageSetup.margins.bottom;
    pageMarginLeft.value=pageSetup.margins.left;
    pageMarginPreset.value=Object.keys(MARGIN_PRESETS).find(key=>MARGIN_PRESETS[key]===pageSetup.margin)??'custom';
  }
  ctexControl?.refresh();
}
function updateDetachedProjectLayout(project,transform){
  if(sourceView.composing||editor.view.composing)return;
  if(!sourceView.hidden)sourceView.flush();
  const owner=project.mainFileId,before=project.file(owner).draft;
  const preamble=parseDocument(before,{fragment:true})?.start;
  if(!preamble)return;
  const after=transform(preamble)+before.slice(preamble.length);
  if(after!==before){
    project.edit(owner,after);
    sourceModeCommits.push({owner,before,after,afterDoc:editor.state.doc,afterPreamble:documentParts.start,sourceText:sourceView.value});
    sourceModeRedos=[];syncUndoButtons();
  }
  applyPageSetup();projectExplorer.changed();nativeTexPreview?.refresh();
}
function updatePageSetup(patch){
  if(desktopFolio?.active){
    if(!desktopFolio.command('pageSetup',{field:'layout',value:patch}))
      throw Error(t('无法应用页面设置。请检查纸张大小和页边距。','Check the paper size and margins.'));
    return;
  }
  const project=projectExplorer?.model;
  const transform=preamble=>writePageSetup(preamble,mergePageLayout(readPageSetup(preamble,activeEngine),patch),activeEngine);
  if(projectFileKind==='tex'&&project&&project.activeFileId!==project.mainFileId){
    updateDetachedProjectLayout(project,transform);
    return;
  }
  if(sourceView.hidden&&nativeWorkspaceRequested()){
    updateNativeLayout(transform);
    return;
  }
  pageSetup=changePageLayout({editor,sourceView,current:pageSetup,preamble:documentParts.start,patch,engine:activeEngine});
  applyPageSetup();
}
function ctexEffectiveSource() {
  if (projectFileKind==='bib' || /\.bib$/i.test(filename)) return '';
  const project=projectExplorer?.model;
  if (projectFileKind==='tex' && project && project.activeFileId!==project.mainFileId) return project.file(project.mainFileId).draft;
  return sourceView?.hidden===false ? sourceView.value : source();
}
function updateCtexEnabled(enabled) {
  const project=projectExplorer?.model;
  if (projectFileKind==='tex' && project && project.activeFileId!==project.mainFileId) {
    if (sourceView.composing || editor.view.composing) return;
    if (!sourceView.hidden) sourceView.flush();
    const owner=project.mainFileId, before=project.file(owner).draft;
    const after=setCtexEnabled(before, enabled);
    if (after===before) return;
    if(sharedDocument)sourceView.applyChanges(textPatch(before,after));
    project.edit(owner, after);
    sourceModeCommits.push({owner,before,after,afterDoc:editor.state.doc,afterPreamble:documentParts.start,sourceText:sourceView.value});
    syncUndoButtons(); sourceModeRedos=[];
    applyPageSetup(); projectExplorer.changed(); return;
  }
  if (!sourceView.hidden) sourceView.flush();
  if (sourceView.hidden) {
    const before=documentParts.start;
    const after=setCtexEnabled(before, enabled);
    if (after===before) return;
    documentParts.start=after;
    if (importedSource) importedSource=setCtexEnabled(importedSource, enabled);
    editor.view.dispatch(closeHistory(editor.state.tr).setDocAttribute('layoutPreamble', after));
    applyPageSetup();
    return;
  }
  const before=sourceView.value, after=setCtexEnabled(before, enabled);
  if (after===before) return;
  if(desktopFolio?.active)return applyMetadataEdit(before,{draft:after,change:textPatch(before,after)[0]});
  sourceView.applyChanges(textPatch(before, after));
  sourceView.flush();
  applyPageSetup();
}
let filename='lineae.tex';
let fileHandle=null;
let savedSource='';
let hasSavedFile=false;
let standaloneHadBom=false;
let desktopTitleTimer;
let sentDesktopTitle;
let autosaveTarget,autosaveTimer;
function scheduleAutosave(target,dirty){
  const toggle=toolbarController.desktop?.autosave;
  if(!toggle || toggle.disabled)return;
  clearTimeout(autosaveTimer);
  if(target!==autosaveTarget){
    autosaveTarget=null;
    toggle.checked=false;
  }
  if(!target || !toggle.checked || !dirty)return;
  autosaveTimer=setTimeout(async()=>{
    if(!toggle.checked || target!==(projectExplorer?.model??fileHandle) || replacingDocument ||
        savingFile || projectExplorer?.busy || compositionActive || editor.view.composing ||
        sourceView.composing || inlineBlockEditor || startPage?.open)return;
    try{
      const saved=await saveDocument(false,{automatic:true});
      if(saved===false && target===autosaveTarget && document.querySelector('.file-conflict-actions'))toggle.checked=false;
    }catch(error){toggle.checked=false;reportFileError(String(error.message??error));}
  },1200);
}
function scheduleDesktopTitle(){
  const desktop=window.lineaeDesktop;
  if(!desktop)return;
  clearTimeout(desktopTitleTimer);
  desktopTitleTimer=setTimeout(updateDesktopTitle,120);
}
function updateDesktopTitle(){
  const desktop=window.lineaeDesktop;
  if(!desktop)return;
  clearTimeout(desktopTitleTimer);
  const project=projectExplorer?.model;
  const atStart=startPage?.open;
  const name=atStart?'':(project?.file(project.activeFileId)?.path??filename).split(/[\\\\/]/).at(-1);
  const dirty=!atStart&&(project
    ? [...project.files.values()].some(file=>file.dirty)
    : !hasSavedFile||(sourceView.hidden?source():sourceView.value)!==savedSource);
  scheduleAutosave(project??fileHandle,dirty);
  const ownerPath=project?null:fileHandle?.nativePath??null;
  if(sentDesktopTitle?.name===name&&sentDesktopTitle.dirty===dirty&&sentDesktopTitle.ownerPath===ownerPath)return;
  const requested={name,dirty,ownerPath};
  sentDesktopTitle=requested;
  toolbarController.desktop?.setTitle(name,dirty);
  desktop.setTitle(name,dirty,ownerPath).catch(error=>{
    if(sentDesktopTitle===requested)sentDesktopTitle=null;
    console.error(error);
  });
}
let documentGeneration=0;
let formatPainter;
// The web editor starts with a blank sheet, without calling load().
let documentAuthored=true;
let importedSource=null;
let importedSnapshot=null;
let verifiedRichSource=null;
function metadataField(key,bodyTitle=bodyTitleFields(documentParts)) {
  return bodyTitle?.[key]??documentMetadata(documentParts.start,key);
}
function readMeta(key) {
  return metadataField(key)?.value??'';
}
let blankTitleGeneration=-1,titleContextCache=null;
function nativeTitleContext(){
  const project=projectExplorer?.model,doc=editor.state.doc;
  const file=project?.file(project.activeFileId);
  if(project&&file?.id!==project.mainFileId)return null;
  const id=documentGeneration+'/'+(file?.path??'');
  if(titleContextCache?.doc===doc&&titleContextCache.id===id&&titleContextCache.draft===file?.draft&&
      titleContextCache.imported===importedSource)return titleContextCache;
  const model=nativeTitleSource(source());
  return titleContextCache={doc,id,model,draft:file?.draft,imported:importedSource,
    createdBlank:!project&&blankTitleGeneration===documentGeneration};
}
function commitNativeTitle(owner,key,value){
  const current=nativeTitleContext();
  if(!current?.model||owner.id!==current.id||owner.model.source!==current.model.source)return false;
  const escaped=key==='date'&&value==='\\today'?value:serialize({type:'text',text:value});
  if((current.model.fields[key]?.value??(key==='date'?undefined:''))===escaped)return true;
  const edit=writeNativeTitleField(current.model,key,escaped,current.createdBlank);
  return edit?applyMetadataEdit(current.model.source,edit):false;
}
async function editMetadata(key,label) {
  if(nativeTexPreview?.openMetadata?.(key))return;
  // Keep the existing dialog for plain fields and native preview. A plain
  // input cannot round-trip math or marked text from the document editor.
  const field=metadataEditors[key]?.editor;
  const paragraph=field?.state.doc.firstChild;
  const plain=paragraph && (paragraph.childCount===0 ||
    (paragraph.childCount===1 && paragraph.firstChild.isText && !paragraph.firstChild.marks.length));
  if(field && sourceView.hidden && !nativeTexPreview?.hasNativeTextFocus?.() && (!field.isEditable || !plain)){
    if(field.isEditable){field.commands.selectAll();field.view.focus();}
    else{
      const range=metadataField(key);
      setSourceMode(true);
      if(range)sourceView.select(range.from,range.to);
    }
    return;
  }
  const raw=readMeta(key);
  const current=key==='date'?(literalTitleValue(raw)??raw).trim():metaDisplay(raw);
  const initial=key==='date'&&!current?'\\today':current;
  const generation=documentGeneration;
  const focus=document.activeElement;
  const value=await askText(label,initial);
  if(generation!==documentGeneration)return;
  if(value!==null&&(value!==current.replace(/[\r\n]/g,'').trim()||(key==='date'&&!metadataField(key))))writeMeta(key,value);
  if(key==='date'&&document.activeElement===document.body){
    if(focus===metaDate&&!metaDate.hidden)metaDate.focus({preventScroll:true});
    else if(sourceView.hidden)editor.view.focus();
    else sourceView.focus();
  }
}
function writeMeta(key,value) {
  const encode=text=>text.split(/(\n|\u2003{1,2})/).map(part=>part==='\n'?'\\\\ ':
      part==='\u2003'?'\\quad ':part==='\u2003\u2003'?'\\qquad ':serialize({type:'text',text:part})).join('');
  const raw=readMeta(key);
  const shown=(key==='date'?literalTitleValue(raw)??raw:metaDisplay(raw)).replace(/[\r\n]/g,'');
  const leading=shown.length-shown.trimStart().length;
  const current=shown.trim();
  const next=shown.slice(0,leading)+value+shown.slice(leading+current.length);
  // Preserve the original TeX outside a literal dialog edit. A date can
  // show an unexpanded expression, unlike the body metadata editors.
  const escaped=key==='date'&&value==='\\today'?value:
    (value&&current&&metadataPatch(raw,shown,next,candidate=>{
      if(key!=='date')return metaDisplay(candidate)===next;
      if(literalTitleValue(raw)!==null)return literalTitleValue(candidate)===next;
      return next.startsWith(shown)||next.endsWith(shown);
    },encode))||encode(value);
  const before=sourceView.hidden?source():sourceView.value;
  const edited=writeDocumentMetadata(before,key,escaped);
  if(!edited||edited.draft===before){renderMeta();return;}
  if(!applyMetadataEdit(before,edited)){refuseStandaloneWriteback(t('无法定位唯一的标题信息，请检查源码。','Check Source for conflicting title fields.'));renderMeta();}
}
function folioModuleEdit(before,{draft,change}){
  if(!desktopFolio.finish()||sourceView.value!==before)return false;
  if(before===draft)return true;
  if(!change||before.slice(0,change.from)+change.insert+before.slice(change.to)!==draft)
    [change]=textPatch(before,draft);
  return desktopFolio.command('moduleEdit',{...change,before})===true;
}
function applyMetadataEdit(before,edited) {
  if(desktopFolio?.active)return desktopFolio.state?.xe?folioModuleEdit(before,edited):
    desktopFolio.command('moduleEdit',{before,...edited});
  if(projectDocument.composition)
    return editIncludeSource(text=>text===before?edited.draft:text,projectDocument.composition.rootId);
  if(!sourceView.hidden){sourceView.applyChanges([edited.change]);sourceView.flush();return true;}
  // The first web sheet has no stored layout yet. Capture the real preamble
  // before changing it, so undo restores both the header and the body.
  if(documentAuthored && editor.state.doc.attrs.layoutPreamble===null)
    editor.view.dispatch(editor.state.tr.setDocAttribute('layoutPreamble',documentParts.start).setMeta('addToHistory',false));
  const {state}=editor;
  const tr=state.tr.setDocAttribute('layoutPreamble',edited.preamble);
  if(edited.bodyField){
    const {command,commandFrom,commandTo}=edited.bodyField;
    const owners=[];
    state.doc.forEach((node,pos)=>{
      if(node.type.name==='layoutCommand'&&node.attrs.command===command)owners.push({node,pos});
    });
    if(owners.length!==1)return false;
    const [{node,pos}]=owners;
    const {from,to,insert}=edited.change;
    const updated=before.slice(commandFrom,from)+insert+before.slice(to,commandTo);
    tr.setNodeMarkup(pos,null,{...node.attrs,command:updated});
  }
  if(edited.addMaketitle){
    let position=0;
    if(edited.maketitleAfterAbstract){
      // AMS keeps the abstract before \maketitle; the command node goes after
      // the abstract container so the rich document matches the new source.
      for(let index=0;index<tr.doc.childCount;index++){
        const child=tr.doc.child(index);
        position+=child.nodeSize;
        if(child.type.name==='blockquote'&&child.attrs.latexEnvironment==='abstract')break;
      }
    }
    tr.insert(position,editor.schema.nodes.layoutCommand.create({command:'\\maketitle'}));
  }
  if(documentAuthored && !projectExplorer?.active){
    editor.view.dispatch(closeHistory(tr));
    return editor.state.doc!==state.doc;
  }
  const projected=sourceProjection(edited.draft,tr.doc.toJSON());
  return Boolean(projected&&dispatchNativeParagraphChange(state,tr,before,edited.draft,edited.change,projected));
}
function persistCitationState() {
  const paths = [...projectResourceReferences(source())]
    .filter(({command,path,fromDefinition})=>!fromDefinition&&['bibliography','addbibresource'].includes(command)&&path.endsWith('.bib'))
    .map(({path})=>path);
  const metadata = writeBibliographyMetadata(documentParts.start, citationLibrary.exportState({ paths }));
  documentParts.start = metadata;
  if (importedSource) importedSource = writeBibliographyMetadata(importedSource, citationLibrary.exportState({ paths }));
  if(sharedDocument && sourceView.hidden)sourceView.applyChanges(textPatch(sourceView.value,importedSource));
  refreshReferences(paper);
}
function loadCitationPreview(text, parsed) {
  const project=projectFileKind==='tex'?projectExplorer?.model:null;
  const active=project?.file(project.activeFileId), main=project?.file(project.mainFileId);
  const sources=new Map();
  let linked=false,hasIncludes=false,hasBiblatexResource=false;
  const embedded=embeddedBibFiles(parsed.start);
  const owners=project?[...new Set([active,main])].filter(Boolean):embedded.length?[null]:[];
  for(const owner of owners){
    for(const {command,path,status} of scanDependencies(!owner||owner===active?text:owner.draft).dependencies){
      if(command==='input'||command==='include')hasIncludes=true;
      if(command!=='bibliography'&&command!=='addbibresource')continue;
      linked=true;
      if(command==='addbibresource')hasBiblatexResource=true;
      if(status!=='literal')continue;
      const target=referenceFilePath(null,path,command);
      const file=project&&[referenceFilePath(owner.path,path,command),target]
        .map(key=>project.files.get(key)).find(candidate=>candidate?.kind==='bib'&&!candidate.missing);
      const generated=target&&embedded.find(entry=>referenceFilePath(null,entry.path,command)===target);
      if(generated&&(!file||generated.overwrite))sources.set(target,generated);
      else if(file)sources.set(file.path,{path:file.path,sourceText:file.draft});
    }
  }
  const inputs=[...sources.values()];
  if(inputs.length!==projectCitationInputs.length||inputs.some(({path,sourceText},index)=>
    path!==projectCitationInputs[index].path||sourceText!==projectCitationInputs[index].sourceText)){
    projectCitationLibrary.restoreState({sources:inputs},{registerAssets:false});
    projectCitationInputs=inputs;
    projectCitationLookup=inputs.length?{
      entriesByKey:new Map(projectCitationLibrary.entries.map(entry=>[entry.key,entry])),
      conflicts:projectCitationLibrary.conflicts,
    }:null;
  }
  // BibTeX's unsrt numbers ordinary citations in encounter order. Leave
  // styles with other ordering rules and separately compiled inputs to TeX.
  const body=linked&&!hasIncludes&&!hasBiblatexResource?parsed.blocks.join('\n'):'';
  const commands=[...sourceStructure(body)];
  const styleToken=commands.find(token=>token.topLevel&&token.value==='\\bibliographystyle');
  const style=styleToken?(/^\s*\{([^{}]*)\}/.exec(body.slice(styleToken.end))?.[1].trim()||null):null;
  const context=projectFileKind==='tex'&&isUnicodeLatex(activeEngine)
    ? projectLayoutPreamble(projectExplorer?.model,parsed.start,activeEngine) : parsed.start;
  const citation=citationConfiguration(context,{style,project,ownerPath:main?.path??active?.path??null});
  const blocked=Boolean(citation&&!citation.supported);
  if(body&&style&&!blocked)paper.dataset.citationStyle=style;
  else delete paper.dataset.citationStyle;
  paper.toggleAttribute('data-unsrt-citations',
    commands.some(token=>token.topLevel&&token.value==='\\bibliographystyle'&&
      /^\s*\{(?:unsrt|unsrtnat)\}/.test(body.slice(token.end)))&&
    !commands.some(token=>token.value==='\\nocite')&&!blocked);
}
const metaBar=document.createElement('section');metaBar.id='document-meta';
const metadataEditors=Object.fromEntries(['title','author'].map(key=>[key,createMetadataEditor({
  className:'doc-'+key,extensions:[TextCommand,TextStyle,LatexStyle,StarterKit.configure({document:false,text:false,paragraph:false,hardBreak:false,
    heading:false,blockquote:false,bulletList:false,orderedList:false,listItem:false,codeBlock:false,horizontalRule:false,history:false,dropcursor:false,gapcursor:false}),
    Underline,Superscript,Subscript,SmallCaps],
  openCompletion:owner=>completion.open(owner),formulaCommands:()=>formulaCommands,insertFormulaCommand,
  commit:value=>{
    const before=sourceView.hidden?source():sourceView.value;
    const edited=writeDocumentMetadata(before,key,value);
    if(!edited||edited.draft===before)return true;
    if(applyMetadataEdit(before,edited))return true;
    refuseStandaloneWriteback(t('无法定位唯一的标题信息，请检查源码。','Check Source for conflicting title fields.'));return false;
  },
  leave:()=>editor.commands.focus('start'),
})]));
const metaTitle=metadataEditors.title.element,metaAuthor=metadataEditors.author.element;
const metaDate=document.createElement('button');metaDate.type='button';metaDate.className='doc-date';
metaDate.addEventListener('click',()=>editMetadata('date',t('日期','Date')));
metaBar.append(metaTitle,metaAuthor,metaDate);documentPage.prepend(metaBar);
let metaDateDisplay='';
function dateTimeProfile(){return readDateTimeProfile(documentParts.start);}
function todayText(){return expandDateTimeMacros('\\today',dateTimeProfile(),normalizeClock());}
function displayDate(raw){return expandDateTimeMacros(raw,dateTimeProfile(),normalizeClock()).trim();}
function metaDisplay(raw){
  const spaced=raw.replace(/\\\\|\\(qquad|quad)(?![A-Za-z@])(?:\{\}|[ \t\r\n]*)/g,
    (source,command)=>command==null?source:command==='quad'?'\u2003':'\u2003\u2003');
  const nodes=importBlocks(spaced);
  const text=node=>node.type==='text'?node.text:node.type==='hardBreak'?'\n':(node.content??[]).map(text).join('');
  return nodes.some(node=>node.type==='raw')?raw:nodes.map(text).join('');
}
function renderMeta() {
  const bodyTitle=bodyTitleFields(documentParts);
  const title=metadataField('title',bodyTitle)?.value??'';
  metadataEditors.title.setSource(title,documentGeneration,documentParts.start);
  metadataEditors.author.setSource(metadataField('author',bodyTitle)?.value??'',documentGeneration,documentParts.start);
  const defaultDate=title&&!/^ams(?:art|book|proc)$/.test(amsClassName(documentParts.start))?'\\today':'';
  const rawDate=metadataField('date',bodyTitle)?.value??defaultDate;
  const expandedDate=expandDateTimeMacros(rawDate,dateTimeProfile(),normalizeClock());
  const dynamic=expandedDate!==rawDate;
  const date=(literalTitleValue(expandedDate)??expandedDate).trim();
  metaDate.textContent=date;
  metaDate.hidden=!date;
  metaDate.setAttribute('aria-label',t('编辑日期','Edit date')+' · '+date);
  metaDate.dataset.dateMark=dynamic?'\\today ¶':'¶';
  metaTitle.dataset.zhPlaceholder='标题';metaTitle.dataset.enPlaceholder='Title';metaTitle.dataset.placeholder=t('标题','Title');
  metaAuthor.dataset.zhPlaceholder='作者';metaAuthor.dataset.enPlaceholder='Author';metaAuthor.dataset.placeholder=t('作者','Author');
}
renderMeta();
const bootstrapEngine=document.documentElement.dataset.typesettingEngine;
const pinnedEngine=['xelatex','lualatex','pdflatex'].includes(bootstrapEngine)?bootstrapEngine:null;
function forcedEngine() {
  return desktopEngineToggle()?(nativeWorkspaceRequested()?'lualatex':'xelatex'):pinnedEngine;
}
let activeEngine=forcedEngine() ?? config.value.typesetting.defaultEngine;
function engineSettingsState(draft,globalDefault=config.value.typesetting.defaultEngine) {
  const project=projectExplorer?.model;
  const choice=project?.engineChoice ?? standaloneChoice;
  const requested=forcedEngine() ?? draft ?? choice;
  const text=sourceView.hidden?source():sourceView.value;
  const liveId=sourceView.hidden && projectDocument.composition ? projectDocument.composition.rootId : project?.activeFileId;
  const result=project?.mainFileId
    ? project.resolveTypesetting(globalDefault,{id:liveId,text},requested)
    : resolveEngine({explicitChoice:requested,globalDefault,source:{path:filename,text}});
  return {result,choice,globalDefault:config.value.typesetting.defaultEngine,project:Boolean(project),
    error:project ? project.persistenceError : preferenceError};
}
function refreshEngine() {
  engineFrame=0;
  if (!settingsPanel || compositionActive || editor.view.composing || sourceView.composing) return;
  // A pinned desktop renderer cannot change in response to typing. Computing
  // its diagnostics here serializes and scans the whole document per key.
  // The settings panel requests diagnostics itself when it is open.
  const resolved=forcedEngine()??engineSettingsState().result.resolvedEngine;
  if (activeEngine!==resolved) {
    activeEngine=resolved;
    sourceView.updatePackageProblems();
    sourceView.updateEngineProblems();
    typesetPagination?.setEngine(activeEngine?getTypesettingProfile(activeEngine):null);
    if(projectFileKind==='tex' && /\\documentclass\s*(?:\[[^\]]*\])?\s*\{(?:subfiles|standalone)\}/.test(documentParts.start))applyPageSetup();
  }
  settingsPanel.refreshEngine();
}
function scheduleEngine() {
  if(settingsPanel && !engineFrame)engineFrame=requestAnimationFrame(refreshEngine);
}
document.addEventListener('lineae-desktop-engine',scheduleEngine);
function persistStandaloneChoice() {
  if(!standaloneKey){if(fileHandle)preferenceError=t('文档偏好无法保存','Document preference cannot be saved');return;}
  try {
    if(standaloneChoice==='auto')localStorage.removeItem(standaloneKey);
    else localStorage.setItem(standaloneKey,standaloneChoice);
  } catch { preferenceError=t('文档引擎设置未保存','Document engine preference could not be saved'); }
}
function changeEngine(choice) {
  preferenceError='';
  if(compositionActive || editor.view.composing || sourceView.composing) {
    throw new Error(t('请先完成输入法组词','Finish composing text first'));
  }
  const project=projectExplorer?.model;
  if(choice===(project?.engineChoice ?? standaloneChoice))return;
  if(project) {
    project.setEngineChoice(choice);
    project.pendingCheckpoint.then(scheduleEngine);
  }
  else {standaloneChoice=choice;persistStandaloneChoice();}
  scheduleEngine();
}
document.addEventListener('compositionstart',()=>{compositionActive=true;},true);
document.addEventListener('compositionend',()=>{
  compositionActive=false;
  if(sharedDocument)setTimeout(()=>sharedDocument?.resume(),0);
  scheduleEngine();
  if(autosaveTarget)scheduleDesktopTitle();
},true);
editor.on('update',scheduleEngine);
const precisionStatus = document.createElement('span');
precisionStatus.id = 'typesetting-precision';
precisionStatus.setAttribute('role', 'status');
precisionStatus.hidden = true;
function reportCjkPrecision(family) {
  precisionStatus.hidden = !family;
  if (!family) return;
  precisionStatus.dataset.zh = family + ' 中文排版预览：字距和断行尚未校准';
  precisionStatus.dataset.en = family + ' CJK preview: spacing and line breaks are uncalibrated';
  precisionStatus.textContent = t(precisionStatus.dataset.zh, precisionStatus.dataset.en);
}
if(!nativeOnlyAcceptance())typesetPagination=installTypesetPagination(documentPage,paper,metaBar,editor,getTypesettingProfile(activeEngine),reportCjkPrecision);
typesetPagination?.setTableContinuation(config.value.interface.continuedTables);
window.addEventListener('lineae-image-layout',()=>{typesetPagination?.refresh();syncImageTab?.({activateRibbon:false});});
function source() {
  if(projectDocument.composition)return projectExplorer.model.file(projectDocument.composition.rootId).draft;
  if(verifiedRichSource?.doc===editor.state.doc&&verifiedRichSource.text===importedSource)return importedSource;
  const document=editor.getJSON();
  const untouched=importedSnapshot!==null && importedSnapshot===JSON.stringify(document);
  // Viewing an imported document must not repair its TeX or serialize visual
  // wrapping. Safe rich edits already update this source and its snapshot.
  if (untouched) return importedSource;
  if(importedSnapshot && projection?.text===importedSource){
    const local=standaloneInlineInsertionSource(projection,JSON.parse(importedSnapshot),document);
    if(local!==null)return local;
  }
  const content=document.content.filter((node,index,nodes)=>
    !(index===nodes.length-1&&node.type==='paragraph'&&!node.content?.length&&nodes[index-1]?.type==='mathBlock'));
  return exportDocument(documentParts,serialize({...document,content},{explicitParagraphs:true,multilineDisplay:true}),{chineseTypesetting:true});
}
savedSource=source();
function identifyImportedBoxes(node) {
  for (const child of node.content ?? []) {
    const mark=child.marks?.find(mark=>mark.type==='boxed');
    // The importer shares this mark object across the text in one source group.
    if (mark && !mark.attrs?.boxId) mark.attrs={...mark.attrs,boxId:crypto.randomUUID()};
    identifyImportedBoxes(child);
  }
}
function resetRichHistory(){
  const state=editor.state,plugins=state.plugins;
  const withoutHistory=plugins.filter(plugin=>!plugin.key.startsWith('history$'));
  if(withoutHistory.length!==plugins.length){
    editor.view.updateState(state.reconfigure({plugins:withoutHistory}).reconfigure({plugins}));
  }
}
function load(text, markSaved = true, preserveSourceHistory = false,
  {requireDocumentEnd=false,reconcile=false,richState=null} = {}) {
  const fragment=projectFileKind==='tex';
  // A child file can be a valid unwrapped fragment. A file already loaded
  // as a complete document cannot lose its delimiters during preview edits.
  const fullDocument=requireDocumentEnd&&(!fragment||Boolean(documentParts.end));
  const parsed=parseDocument(text,{fragment:fragment&&!fullDocument});
  if(!parsed||(fullDocument&&!parsed.end))throw new Error(t('无法识别文档','Invalid document'));
  formatPainter?.cancel();
  if(markSaved){leaveSharedDocument();clearFileConflict();nativeTexPreview?.documentChanged();}
  projectDocument.composition=null;
  const wasApplying = syncApplying; syncApplying = true;
  try {
  clearWritebackNotice();
  // A checkpoint restore reloads the exact pre-session text, and a source
  // session re-import reloads text the undo lineage still describes, so the
  // depth-keyed source entries for edits made before the session stay valid
  // and must survive both reloads; any other load replaces the document and
  // invalidates them.
  if (!preserveSourceHistory) standaloneSourceHistory=new StandaloneSourceHistory();
  if (markSaved) {clearProjectAssets();sourceModeEntry=undefined;sourceModeCommits=[];sourceModeRedos=[];nativeParagraphTransitions.clear();}
  citationLibrary.restoreState(readBibliographyMetadata(text));
  loadCitationPreview(text,parsed);
  // The book/report heading mapping must be active before blocks are imported;
  // applyProfile() runs later, during pagination, which is too late for the
  // initial \chapter -> heading conversion.
  const context = projectFileKind==='tex' && isUnicodeLatex(activeEngine)
    ? projectLayoutPreamble(projectExplorer?.model,parsed.start,activeEngine) : parsed.start;
  const documentClass = documentClassFromSource(context);
  setSerializationClass(documentClass);
  setHeadingBase(isChapteredDocument(documentClass) ? 'chapter' : null);
  setNamedFontSizes(namedFontSizes(parsed.start));
  // Theorem environments follow the declarations in this document's preamble.
  setTheoremSource(context);
  setRestatableSource(text);
  setDateTimeProfile(readDateTimeProfile(parsed.start));
  // Project include fragments have no preamble; keep the class of the main file.
  if (/\\documentclass/.test(parsed.start)) homeRibbon?.setDocumentClass?.(documentClass);
  // Preserve imported source exactly. Unsupported blocks remain directly accessible in source mode.
  documentParts=parsed;
  const environmentDefinitions=activeEngine!=='pdflatex'?loadEnvironmentDefinitions(context,{
    engine:activeEngine,
    readFile:projectDefinitionSource,
  }):{packages:[],definitions:new Map(),commands:new Map(),theorems:new Map()};
  currentEnvironmentDefinitions=environmentDefinitions;
  const acronymContext=isUnicodeLatex(activeEngine)
    ? createAcronymContext(text,{preamble:context,environmentDefinitions}) : null;
  const glossaryContext=isUnicodeLatex(activeEngine)
    ? createGlossaryContext(text,{preamble:context,environmentDefinitions,documentClass}) : null;
  registerTheoremKinds(environmentDefinitions.theorems);
  let colors=activeEngine==='pdflatex'?null:colorContext(context,environmentDefinitions.packages);
  const attrs={layoutPreamble:parsed.start,pageFurniture:readPageFurniture(parsed.start)};
  // A new clock sample changes the root markup and remounts every formula.
  // Pagination samples its own clock when it draws headers and footers.
  const previous=editor.state.doc.attrs;
  if(reconcile && previous.layoutPreamble===parsed.start && previous.pageFurniture?.clock)
    attrs.pageFurniture.clock=previous.pageFurniture.clock;
  let target=richState?.doc;
  if(!target){
    const macroCommands=staticMacroCommands(context,environmentDefinitions);
    const bodyTitle=bodyTitleFields(parsed);
    const content=editorSourceBlocks(parsed.blocks,macroCommands).flatMap(({raw:block,macroCommands,figureDefinition})=>{
      const nodes=importEditorBlocks(block,{figureDefinition,documentClass,environmentDefinitions,engine:activeEngine,colors,macroCommands,bodyTitle,
        ...(acronymContext&&{acronym:acronymContext}),...(glossaryContext&&{glossary:glossaryContext})});
      colors=bodyColorContext(block,colors);
      return nodes;
    });
    finalizeGlossaryLists(glossaryContext);
    // A leading or trailing break needs an adjacent editable line.
    if(content[0]?.type==='pageBreak')content.unshift({type:'paragraph'});
    if(content.at(-1)?.type==='pageBreak')content.push({type:'paragraph'});
    for(const block of content)identifyImportedBoxes(block);
    // A live Source refresh can recreate an unchanged display. Retain its
    // editing provenance only for a matching occurrence in this document.
    // A newly opened file's gathered environments always belong to its author.
    if(reconcile&&!markSaved){
      const prior=[];
      editor.state.doc.descendants(node=>{
        if(node.type.name==='mathBlock')prior.push(node.attrs);
      });
      const displays=[];
      function collect(block){
        if(block.type==='mathBlock')displays.push(block.attrs);
        else block.content?.forEach(collect);
      }
      content.forEach(collect);
      if(prior.length===displays.length)displays.forEach((attrs,index)=>{
        const old=prior[index];
        if(old.splitDisplay&&old.latex===attrs.latex&&old.delimiter===(attrs.delimiter??null))
          attrs.splitDisplay=true;
      });
    }
    target=editor.schema.nodeFromJSON({type:'doc',attrs,content:content.length?content:[{type:'paragraph'}]});
  }
  // A new file must not reuse MathLive node views from the previous document:
  // their delayed shape/focus callbacks can write an old formula value into a
  // reused field after the new document has been mounted. Replace the rich
  // document with an empty paragraph first so ProseMirror destroys those views.
  if(markSaved&&editor.view.dom.querySelector('math-field'))
    editor.chain().setMeta('addToHistory',false)
      .setContent({type:'doc',attrs:editor.state.doc.attrs,content:[{type:'paragraph'}]}).run();
  const local=reconcile ? reconcileSourceDocument(editor.state,target) : null;
  mountDocumentFormulas(editor,()=>{
    if(local){
      if(local.docChanged)editor.view.dispatch(local);
    }else editor.chain().setMeta('addToHistory',false).setContent(target)
      .command(({tr})=>{
        tr.setDocAttribute('layoutPreamble',attrs.layoutPreamble);
        tr.setDocAttribute('pageFurniture',attrs.pageFurniture);
        return true;
      }).run();
  });
  if(markSaved){
    // Mapping old history through a non-history import leaves undo steps that
    // can insert content from the previous file into the newly opened one.
    resetRichHistory();
    syncUndoButtons();
  }
  refreshReferences(paper,editor);syncTableAttributes();
  documentAuthored=false;
  importedSource=text;importedSnapshot=JSON.stringify(editor.getJSON());
  if(markSaved) {savedSource=text;documentGeneration++;}
  if (markSaved) sourceView.reset(text);
  projection=sourceProjection(text,editor.getJSON(),{fragment:projectFileKind==='tex'});
  syncPending=false;
  renderMeta();
  pageSetup=readPageSetup(documentParts.start);
  applyPageSetup();
  } finally { syncApplying = wasApplying; }
}
let returnedDraft, sourceModeDoc, sourceModeState, sourceModeComposition;
function setSourceMode(active,{focus=true}={}) {
  if(active && inlineBlockEditor && !inlineBlockEditor.apply())return;
  if (!active && projectFileKind==='bib') {sourceView.error(t('BibTeX 文件只能使用源码模式','BibTeX files use Source mode'));return;}
  if (editor.view.composing || sourceView.composing) { sourceView.error(t("请先完成当前输入。","Finish the current composition before switching modes.")); return; }
  if(active)documentFind.hide();
  if (active === !sourceView.hidden) return;
  formatPainter?.cancel();
  if(active && headerFooterMode)closeHeaderFooter({focus:false});
  if (active) {
    if(projectExplorer?.active)projectWorkspace.select('source',projectFileKind);
    sourceModeComposition=null;
    if(projectDocument.composition){
      const text=source(), project=projectExplorer.model;
      sourceModeComposition={project,fileId:project.activeFileId,
        session:captureRichSession(editor,projectDocument.composition,text)};
      projectDocument.composition=null;load(text,false);
    }
    const unchanged = returnedDraft?.doc === editor.state.doc && returnedDraft?.imported === importedSource && returnedDraft?.preamble === documentParts.start;
    sourceModeEntry=unchanged ? returnedDraft.text : source();
    projection=sourceProjection(sourceModeEntry,editor.getJSON(),{fragment:projectFileKind==='tex'});
    // Restoring this checkpoint must not group subsequent replacements with
    // typing from before the user left Document, even on a fast view switch.
    if(!projectExplorer?.active)editor.view.dispatch(closeHistory(editor.state.tr));
    sourceModeDoc=editor.state.doc;
    sourceModeState=sharedDocument||projectExplorer?.active?null:captureStandaloneState();
    sourceView.open(sourceModeEntry, true);
    sourceToolbar?.sourceTarget();
  } else {
    try {
      const text = sourceView.value;
      const untouched = text === sourceModeEntry && editor.state.doc === sourceModeDoc;
      // The depth-keyed source entries describe the pre-session undo lineage
      // and stay valid across the re-import: they gate on doc equality and
      // their sources become current again when undo pops the checkpoint.
      if (!untouched && (text !== importedSource || importedSnapshot !== JSON.stringify(editor.getJSON())))
        load(text, false, true, {requireDocumentEnd:true,reconcile:true});
      // A temporary preview may have mapped an earlier undo step through
      // a deletion. If all source bytes came back, restore the original
      // ProseMirror history and selection instead of committing that mapping.
      if(sourceModeState&&text===sourceModeEntry&&editor.state!==sourceModeState)
        restoreRichSourceState(sourceModeState,text);
      if(projectExplorer?.active)projectWorkspace.select('body',projectFileKind);
      if(!untouched||projection?.text!==text)projection=sourceProjection(text,editor.getJSON(),{fragment:projectFileKind==='tex'});
      syncPending=false;
      if(!sharedDocument && sourceModeEntry!==undefined && sourceModeEntry!==text){
        // A source commit forks any pending body redo. Keep the old undo
        // lineage in beforeState, including its depth-indexed TeX spelling.
        if(sourceModeState&&redoDepth(editor.state)){
          resetRichHistory();
          standaloneSourceHistory=new StandaloneSourceHistory();
        }
        sourceModeCommits.push({before:sourceModeEntry,after:text,afterDoc:editor.state.doc,afterPreamble:documentParts.start,
          beforeState:sourceModeState,afterState:sourceModeState?captureStandaloneState():null});
        sourceModeRedos=[];
      }
      sourceModeEntry=undefined;
      sourceModeDoc=undefined;
      sourceModeState=undefined;
      returnedDraft = {doc: editor.state.doc, imported: importedSource, preamble: documentParts.start, text};
      sourceView.close();
      const cached=sourceModeComposition;
      sourceModeComposition=null;
      if(cached && cached.project===projectExplorer?.model && cached.fileId===cached.project.activeFileId &&
          cached.session.richSource===text &&
          restoreRichSession(editor,cached.session,cached.project.file(cached.fileId),cached.project,projectDocument)){
        refreshReferences(paper);syncTableAttributes();documentOutline.relocalize();syncUndoButtons();
      }
      showProjectComposition();
      syncUndoButtons();
      if(focus)editor.view.focus();
    } catch (error) {
      sourceView.error(error.message);
      return;
    }
  }
  updateSourceButton();
  updateEnvironment();
  syncImageTab?.();
  nativeTexPreview?.documentModeChanged?.();
}
function locateMissingCitation(missing) {
  setSourceMode(true);
  sourceView.select(missing.start, missing.start + missing.key.length);
}
document.querySelector('#download').disabled=false;
// Tauri replaces confirm with a Promise. Starting a file picker while its
// confirmation sheet is still open can strand the picker on macOS.
async function confirmMathPlaceholders(automatic=false) {
  const text=sourceView.hidden?null:sourceView.value;
  let count=text?(text.match(/\\placeholder\{/g)?.length??0):0;
  if(text===null)editor.state.doc.descendants(node=>{
    if(['math','mathBlock'].includes(node.type.name))count+=(node.attrs.latex?.match(/\\placeholder\{/g)?.length??0);
  });
  if(!count)return true;
  if(automatic)return false;
  try{
    return await confirm(t(`仍有 ${count} 个公式占位符未填写；保存后这些位置将留空。是否继续？`,
      `${count} formula placeholders are unfinished and will be empty after saving. Continue?`));
  }catch(error){
    reportFileError(error);
    return false;
  }
}
const CTEX_SAVE_NOTICE='检测到您输入了中文，在保存时为您自动加入ctex声明';
async function ensureCtexBeforeSave(snapshot, {notify=true}={}) {
  if (!snapshot) return snapshot;
  const project=projectExplorer?.model;
  // Project saves preserve the on-disk source (comments, CRLF and exact
  // spelling). ctex can be enabled explicitly in Settings; only
  // standalone/export saves receive the automatic declaration. BibTeX is not a
  // TeX document and must never receive a ctex declaration.
  if (projectFileKind==='tex' && project) return snapshot;
  if (projectFileKind==='bib' || /\.bib$/i.test(filename)) return snapshot;
  const text=snapshot.text??'';
  const analysis=analyzeCtexSource(text);
  if (analysis.enabled || analysis.hasOtherCjkProvider || !hasHanDocumentText(text)) return snapshot;
  if (notify) await noticeDialog({title:CTEX_SAVE_NOTICE});
  snapshot.text=setCtexEnabled(text, true);
  if (sharedDocument && sourceView.hidden) {
    if (sourceView.value===snapshot.original) {
      sourceView.applyChanges(textPatch(snapshot.original,snapshot.text));
      refreshSharedDocument();
    }
  } else if (!sourceView.hidden) {
    const before=sourceView.value;
    if (!analyzeCtexSource(before).enabled) {
      sourceView.applyChanges(textPatch(before, setCtexEnabled(before, true)));
      sourceView.flush();
    }
  } else {
    if (snapshot.original===importedSource) {
      importedSource=snapshot.text;
      importedSnapshot=JSON.stringify(editor.getJSON());
    }
    const preamble=setCtexEnabled(documentParts.start, true);
    if (preamble!==documentParts.start) {
      documentParts.start=preamble;
      editor.view.dispatch(closeHistory(editor.state.tr).setDocAttribute('layoutPreamble', preamble));
    }
  }
  ctexControl?.refresh();
  return snapshot;
}
function withDocumentBom(text) {
  const project=projectExplorer?.model;
  const hadBom=project ? project.file(project.activeFileId).hadBom : standaloneHadBom;
  return hadBom?'\uFEFF'+text:text;
}
function downloadBlob(name,blob){
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=url;link.download=name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function downloadProject() {
  if(projectExplorer?.busy || (inlineBlockEditor && !inlineBlockEditor.apply()))return;
  if(!await confirmMathPlaceholders())return;
  const status=document.querySelector('#status');
  try {
    const project=projectExplorer?.model;
    if(project){
      const {main,files}=localFiles(project,filename,currentDocumentText(),standaloneHadBom,fileHandle,savedSource);
      const entries=files.map(file=>[file.path,file.blob??((file.bom?'\uFEFF':'')+file.source)]);
      downloadBlob(main.split('/').pop().replace(/\.tex$/i,'')+'.zip',await buildProjectZip(entries));
      return;
    }
    const draft=withDocumentBom(sourceView.hidden?source():sourceView.value);
    // An imported/opened file keeps its exact bytes on export. ctex is opt-in
    // for such sources; only documents authored in the editor (no standalone
    // file identity) receive the automatic declaration and notice.
    const imported=Boolean(standaloneKey||fileHandle);
    const text=imported?draft:(await ensureCtexBeforeSave({original:draft,text:draft},{notify:true})).text;
    const assets=new Map(projectAssets().filter(([path])=>safeProjectPath(path)));
    const name=safeProjectPath(filename)?filename:'lineae.tex';
    const dependencies=[];
    let rootPreamble;
    const addDependencies=(source,ownerPath,auxiliaryRoot,fromDefinition,importRoot)=>{
      const add=reference=>dependencies.push(fromDefinition?{...reference,fromDefinition:true}:reference);
      const graphics=auxiliaryRoot===undefined?[...literalGraphicsReferences(source)]:[];
      const raw=new Set(graphics.map(reference=>reference.path));
      const preamble=ownerPath!==name&&auxiliaryRoot===undefined ? (rootPreamble??=parseDocument(text)?.start??'') : '';
      for(const reference of documentResourceReferences(source,assets,{mainFile:name,preamble,auxiliaryRoot,importRoot})){
        if(reference.command!=='includegraphics'||!raw.has(reference.path))add(reference);
      }
      if(auxiliaryRoot!==undefined)return;
      if(activeEngine==='xelatex')for(const path of attachedPackagePaths(source,ownerPath,assets))add({path});
      if(!graphics.length)return;
      const overlay=/\.(?:pdf|eps|ps)_tex$/i.test(ownerPath);
      if(activeEngine!=='xelatex'&&!overlay){
        for(const reference of graphics)add(reference);
        return;
      }
      const config=graphicsReferenceConfiguration(source,{engine:activeEngine,ownerPath});
      for(const reference of graphics){
        const resolution=resolveGraphicsReference(reference.path,{ownerPath,config,assets});
        add({...reference,path:resolution.status==='resolved'?resolution.path:reference.path});
      }
    };
    addDependencies(text,name);
    const required=new Map();
    const missing=new Set();
    const expanded=new Set();
    for(const reference of dependencies){
      const {auxiliaryRoot,fromDefinition,importRoot}=reference;
      const wanted=reference.path.replace(/^\.\//,'');
      const actual=assets.has(wanted)?wanted:auxiliaryRoot===undefined?
        [...assets.keys()].find(key=>key.replace(/\.[^./]+$/,'')===wanted):undefined;
      if(!actual){if(!fromDefinition)missing.add(wanted);continue;}
      if(actual===name)continue;
      const file=assets.get(actual);
      required.set(actual,file);
      if(readsProjectReferences(reference,actual)){
        const visit=actual+'\0'+(auxiliaryRoot??'')+'\0'+Boolean(fromDefinition)+'\0'+(importRoot??'');
        if(expanded.has(visit))continue;
        expanded.add(visit);
        addDependencies(await file.text(),actual,auxiliaryRoot,fromDefinition,importRoot);
      }
    }
    if(missing.size) {
      status.hidden=false;status.textContent=t('缺少项目资源','Missing project assets')+': '+[...missing].join(', ');
      return;
    }
    const zip=await buildProjectZip([[name,text],...[...required].filter(([path])=>path!==name)]);
    downloadBlob(name.replace(/\.tex$/i,'')+'.zip',zip);
  } catch(error) {
    status.hidden=false;status.textContent=error.message;
  }
}
async function prepareExplicitSave(options={}) {
  if (sourceView.composing || editor.view.composing || Object.values(metadataEditors).some(field=>field.editor.view.composing)) return null;
  if(sourceView.hidden)for(const field of Object.values(metadataEditors))field.flush();
  if(!await confirmMathPlaceholders(options.automatic))return null;
  if(sourceView.hidden)for(const field of editor.view.dom.querySelectorAll('math-field'))
    field.dispatchEvent(new Event('lineae-flush-math-input'));
  const readDraft=()=>sourceView.hidden ? source() : sourceView.value;
  const original=readDraft();
  const project=projectExplorer?.model;
  const input=project && projectFileKind==='tex' ? projectInputSource(project,project.activeFileId,original,activeEngine) : original;
  const formatted=!options.automatic && sourceView.indentOnSave && projectFileKind!=='bib' ? indentLatex(input) : null;
  const generation=documentGeneration;
  const isCurrentDocument=()=>generation===documentGeneration;
  const snapshot={
    original, text:formatted?.text ?? input, isCurrentDocument,
    commit() {
      // The saved snapshot is authoritative on disk. Only apply its changes
      // to the editor if it still holds that snapshot's original source.
      if(!isCurrentDocument() || sourceView.composing || editor.view.composing || readDraft()!==original)return;
      if(input===original && !formatted?.changes.length)return;
      // CodeMirror positions count a CRLF pair as one logical newline.
      const preamble=input===original ? [] : textPatch(original.replace(/\r\n?/g,'\n'),input.replace(/\r\n?/g,'\n'));
      const rich=sourceView.hidden;
      if(rich)setSourceMode(true);
      sourceView.applySaveFormatting(preamble,formatted?.changes ?? [],input);
      if(rich)setSourceMode(false);
    }
  };
  // Direct saves (Ctrl+S / file picker / project save) preserve the source;
  // the ZIP export path applies the ctex notice and declaration explicitly.
  return options.autoCtex ? await ensureCtexBeforeSave(snapshot, options) : snapshot;
}
let savingFile=false,statusNoticeTimer;
function showStatusNotice(status,text){
  clearTimeout(statusNoticeTimer);
  status.textContent=text;
  status.hidden=false;
  statusNoticeTimer=setTimeout(()=>{
    if(status.textContent===text)status.hidden=true;
  },3200);
}
function clearFileConflict(){
  const status=document.querySelector('#status');
  if(!status.querySelector('.file-conflict-actions'))return;
  status.replaceChildren();status.hidden=true;
}
function reportSaveConflict(error,name,{copy,reload,retry}){
  const kind=fileConflictKind(error);
  const reason=String(error?.message??error);
  const title=kind==='busy'?t('文件正在使用或为只读','File is in use or read-only'):
    kind==='missing'?t('磁盘上的文件已移除','File is missing on disk'):t('磁盘上的文件已更改','File changed on disk');
  const status=document.querySelector('#status');
  status.textContent=`${title} · ${name}`;
  if(/save committed but requires review/i.test(reason))status.append(document.createTextNode(` · ${reason}`));
  status.hidden=false;
  const actions=document.createElement('span');actions.className='file-conflict-actions';
  const choices=[['copy','另存副本…','Save a copy…',copy]];
  if(kind==='changed'&&reload)choices.push(['reload','重新读取…','Reload from disk…',reload]);
  if((kind==='busy'||kind==='missing')&&retry)choices.push(['retry','重试','Retry',retry]);
  for(const [key,zh,en,action] of choices){
    const button=document.createElement('button');button.type='button';
    button.dataset.fileConflict=key;
    button.dataset.zh=zh;button.dataset.en=en;button.textContent=t(zh,en);
    button.onclick=async()=>{
      try{await action();}
      catch(error){
        if(error?.name!=='AbortError'&&status.contains(actions))status.firstChild.textContent=String(error?.message??error);
      }
    };
    actions.append(button);
  }
  status.append(actions);
}
async function saveDocument(saveAs=false,{duringReplacement=false,copyOnly=false,automatic=false,all=false}={}) {
  if(desktopFolio?.active&&!desktopFolio.finish())return false;
  if(replacingDocument&&!duringReplacement)return false;
  if(inlineBlockEditor && !inlineBlockEditor.apply())return false;
  if(sharing?.role==='owner' && !automatic && !saveAs && !copyOnly && document.body.dataset.collaboration==='connected'){
    try{
      editor.view.domObserver.flush();
      const text=currentDocumentText();
      if(text!==sourceView.value)return false;
      await sharing.save(sharedDocument,true);
      savedSource=text;
      return true;
    }catch(error){reportFileError(error);return false;}
  }
  if(projectExplorer?.busy)return false;
  if(savingFile){
    if(!automatic)saveProgress.hidden=false;
    return false;
  }
  savingFile=true;
  const progress=t('正在保存…','Saving…');
  saveProgress.textContent=progress;
  saveProgress.hidden=automatic;
  try {
    const projectSave=projectExplorer?.active&&!saveAs;
    const snapshot=projectSave?null:await prepareExplicitSave({automatic});
    if(!projectSave&&!snapshot)return false;
    if(projectSave)return await projectExplorer.save({automatic,all});
    return await writeDocument(snapshot,saveAs,!duringReplacement&&!automatic,copyOnly,automatic);
  }finally{
    savingFile=false;
    saveProgress.hidden=true;
  }
}
function saveTarget(name){
  const bib=/\.bib$/i.test(name);
  return window.showSaveFilePicker({suggestedName:name,types:[{
    description:bib?'BibTeX':'LaTeX',accept:{'text/plain':[bib?'.bib':'.tex']},
  }]});
}
async function writeFileHandle(handle,text,expected){
  if(!handle.nativePath){
    const bytes=expected===undefined?undefined:new TextEncoder().encode(expected);
    return writeBrowserFile(handle,text,{expected:bytes,requestPermission:true});
  }
  const version=expected??await handle.readVersion?.();
  const writer=await handle.createWritable({expectedContents:version??undefined,expectMissing:version===null});
  try{await writer.write(text);await writer.close();}
  catch(error){try{await writer.abort?.();}catch{}throw error;}
}
function nativePathKey(path){
  if(!path||!/^(?:[A-Za-z]:[\\/]|[\\/]{2})/.test(path))return path;
  const windows=path.replaceAll('\\','/').replace(/^\/\/\?\/(UNC\/)?/i,(_,unc)=>unc?'//':'');
  return portablePathKey(windows);
}
async function sameFileHandle(handle,other){
  if(!handle||!other)return false;
  if(handle===other)return true;
  if(handle.nativePath||other.nativePath)return nativePathKey(handle.nativePath)===nativePathKey(other.nativePath);
  return Boolean(await handle.isSameEntry?.(other));
}
async function isProjectFile(handle,project,path){
  if(handle.nativePath){
    const root=project.adapter.root?.replace(/[\\/]$/,'');
    return Boolean(root)&&nativePathKey(handle.nativePath)===nativePathKey(root+'/'+path);
  }
  if(!handle.isSameEntry||!project.adapter.resolve)return false;
  try{return await handle.isSameEntry(await project.adapter.resolve(path));}
  catch(error){if(error?.name==='NotFoundError')return false;throw error;}
}
const chooseAnotherLocation=()=>t('副本需要不同的文件名或位置。','Choose a different name or location for the copy.');
async function writeDocument(snapshot,saveAs,allowDownload,copyOnly,automatic=false) {
  const project=projectExplorer?.model;
  const name=filename.split('/').at(-1);
  const status=document.querySelector('#status');
  const text=withDocumentBom(snapshot.text);
  try{validateProjectText(text);}
  catch{
    reportFileError(t('保存失败，源码含不完整的 Unicode 字符，请修正后重试。','Save failed. Correct the incomplete Unicode character in Source and try again.'));
    return false;
  }
  if(window.showSaveFilePicker||(!saveAs&&fileHandle)) {
    const previous=project?null:fileHandle;
    const previousText=previous ? withDocumentBom(savedSource) : undefined;
    let handle=saveAs?null:previous;
    let sameFile=false;
    try {
      if(!handle)handle=await saveTarget(name);
      sameFile=await sameFileHandle(handle,previous);
      if((copyOnly&&sameFile)||(project&&await isProjectFile(handle,project,filename))){
        const message=chooseAnotherLocation();
        if(status.querySelector('.file-conflict-actions'))status.firstChild.textContent=message;
        else showStatusNotice(status,message);
        return false;
      }
      if(!snapshot.isCurrentDocument())return;
      await writeFileHandle(handle,text,sameFile?previousText:undefined);
    } catch(error) {
      if(!snapshot.isCurrentDocument())return;
      status.hidden=false;
      if(error?.name==='AbortError'){
        if(!status.querySelector('.file-conflict-actions'))showStatusNotice(status,t('已取消保存','Save cancelled'));
        return false;
      }
      const reason=String(error?.message ?? error);
      if(fileConflictKind(error)){
        reportSaveConflict(error,handle?.name??name,{
          copy:()=>saveDocument(true,{copyOnly:true}),
          reload:sameFile&&previous?.getFile?()=>reloadStandalone(previous):null,
          retry:()=>saveDocument(saveAs,{copyOnly}),
        });
        return false;
      }
      reportFileError(t('保存失败','Save failed')+' · '+reason);
      console.warn(t('保存','Save'),error);
      return false;
    }
    if(!snapshot.isCurrentDocument())return false;
    if(project){showStatusNotice(status,t('已保存副本','Copy saved'));return true;}
    fileHandle=handle;
    if(handle.name)filename=handle.name;
    const key=await engineStorageKey(filename,new TextEncoder().encode(text),handle).catch(()=>null);
    if(!snapshot.isCurrentDocument())return false;
    standaloneKey=key;persistStandaloneChoice();
    rememberDocument(filename,handle,key);
    savedSource=snapshot.text;hasSavedFile=true;
    snapshot.commit();
    scheduleDesktopTitle();
    if(automatic)return true;
    sourceView.refresh();
    const draft=sourceView.hidden?source():sourceView.value;
    showStatusNotice(status,draft===savedSource ? t('已保存','Saved') :
      t('已保存此前的版本，仍有未保存的更改','Saved snapshot. Newer changes are unsaved.'));
    return true;
  }
  if(allowDownload){
    downloadBlob(name,new Blob([text],{type:'text/plain;charset=utf-8'}));
    showStatusNotice(status,t('已下载副本','Copy downloaded'));
  }
  else reportFileError(t('此浏览器无法确认本地保存，可下载副本。','This browser cannot confirm a local save. You can download a copy.'));
  return false;
}
const standaloneHandlePrefix='lineae:document-engine:handle:';
async function engineStorageKey(name,bytes,handle) {
  if(handle?.nativePath)return 'lineae:document-engine:path:'+handle.nativePath;
  if(handle?.isSameEntry){
    const id=await handleStorageId(handle);
    if(id)return standaloneHandlePrefix+id;
  }
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return 'lineae:document-engine:'+name+':'+Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
async function readStandalone(file) {
  const bytes=new Uint8Array(await file.arrayBuffer());
  const hadBom=bytes[0]===0xEF&&bytes[1]===0xBB&&bytes[2]===0xBF;
  let text;
  try {text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch {throw new DOMException(t('文件编码不受支持，请选择 UTF-8 文件','Unsupported file encoding. Select a UTF-8 file.'),'EncodingError');}
  return {bytes,hadBom,text};
}
async function openStandalone(file,handle,ask=true,recentId) {
  const progress=document.createElement('dialog');
  progress.className='file-load-progress';
  progress.setAttribute('aria-label',t('正在打开文件','Opening file'));
  const word=document.createElement('span');
  word.setAttribute('aria-hidden','true');
  progress.append(word);
  document.body.append(progress);
  progress.addEventListener('cancel',event=>event.preventDefault());
  progress.showModal();
  try {
    let loaded=await readStandalone(file);
    const priorSaved=savedSource;
    if(!await approveDocumentReplacement(ask))return;
    // The Save choice can replace the very file captured by the open picker.
    if(priorSaved!==savedSource && await sameFileHandle(handle,fileHandle)){
      file=await handle.getFile();
      loaded=await readStandalone(file);
    }
    const key=await engineStorageKey(file.name,loaded.bytes,handle).catch(()=>null);
    await mountStandalone(file,handle,loaded,key,recentId);
  } finally {progress.close();progress.remove();}
  // The modal temporarily owns focus. If closing it returned focus to the
  // paper, its DOM selection can still point at a reused cell in the old file.
  if(editor.view.hasFocus())editor.view.focus();
}
async function mountStandalone(file,handle,{hadBom,text},key,recentId) {
  let stored, readError=false;
  try {stored=localStorage.getItem(key);} catch {readError=true;}
  const choice=['xelatex','lualatex','pdflatex'].includes(stored)?stored:'auto';
  const previousEngine=activeEngine;
  if (/\\(?:math(?:scr|cal|rsfs|bcal|bscr|bfscr)|mathbfcal|bm|boldsymbol|hm|heavysymbol|bmdefine|DeclareBoldMathCommand|mathbb|mathds|mathbbm|mathbbmss|mathbbmtt)(?![A-Za-z])/.test(text)) {
    const engine=resolveEngine({explicitChoice:forcedEngine()??choice,globalDefault:config.value.typesetting.defaultEngine,
      source:{path:file.name,text}}).resolvedEngine;
    if (engine==='xelatex' || engine==='lualatex' && /mathrsfs|calrsfs|dutchcal|dsfont/.test(text))
      await loadXeAlphabetFonts(text,engine);
    if (engine==='xelatex' || activeEngine==='xelatex') activeEngine=engine;
  }
  const names=handle?.siblingImages?[...new Set([...literalGraphicsReferences(text)]
    .filter(ref=>!ref.fromDefinition).map(ref=>ref.path.replace(/^\.\//,''))
    .filter(path=>safeProjectPath(path)&&!path.includes('/')&&/\.(png|jpe?g|gif|webp)$/i.test(path)))]:[];
  const images=names.length?await handle.siblingImages(names,document.documentElement.lang.startsWith('en'))
    .catch(()=>[]):[];
  try {load(text);} catch(error) {activeEngine=previousEngine;throw error;}
  for(const [path,image] of images)if(names.includes(path))rememberAsset(path,image);
  if(activeEngine!==previousEngine) typesetPagination?.setEngine(activeEngine?getTypesettingProfile(activeEngine):null);
  standaloneHadBom=hadBom;
  rememberDocument(file.name,handle,key,recentId);
  fileHandle=handle;filename=file.name;hasSavedFile=true;standaloneKey=key;preferenceError=key?'':t('文档偏好无法保存','Document preference cannot be saved');
  if(readError)preferenceError=t('无法读取文档设置','Document settings unavailable');
  standaloneChoice=choice;
  sourceView.refresh();scheduleEngine();scheduleDesktopTitle();
  startPage?.finish();
}
async function reloadStandalone(handle){
  return withDocumentReplacement(async()=>{
    if(fileHandle!==handle)return;
    const before=currentDocumentText();
    const approved=await confirmDialog({
      title:t('重新读取磁盘版本并放弃当前草稿？','Reload from disk and discard the current draft?'),
      confirm:t('重新读取','Reload'),
    });
    if(!approved)return;
    const file=await handle.getFile();
    const loaded=await readStandalone(file);
    if(before!==currentDocumentText()||!canLeaveDocument())return;
    await mountStandalone(file,handle,loaded,standaloneKey);
    showStatusNotice(document.querySelector('#status'),t('已重新读取','Reloaded from disk'));
  });
}
async function saveProjectCopy(project,file){
  validateProjectText(file.draft);
  const name=file.path.split('/').at(-1);
  const text=file.hadBom?'\uFEFF'+file.draft:file.draft;
  if(window.showSaveFilePicker){
    const target=await saveTarget(name);
    if(await isProjectFile(target,project,file.path))throw new Error(chooseAnotherLocation());
    await writeFileHandle(target,text);
  }else{
    downloadBlob(name,new Blob([text],{type:'text/plain;charset=utf-8'}));
  }
  showStatusNotice(document.querySelector('#status'),window.showSaveFilePicker?t('已保存副本','Copy saved'):t('已下载副本','Copy downloaded'));
}
let replacingDocument=false;
function canLeaveDocument(){
  return !savingFile&&!editor.view.composing&&!sourceView.composing;
}
async function withDocumentReplacement(action){
  if(replacingDocument||projectExplorer?.busy||!canLeaveDocument())return;
  replacingDocument=true;
  try{return await action();}
  finally{replacingDocument=false;}
}
async function approveDocumentReplacement(ask=true) {
  if(inlineBlockEditor && !inlineBlockEditor.apply())return false;
  if(!canLeaveDocument())return false;
  if(sharing?.disk && sharedDocument.synced && sharing.unsaved){
    try{await sharing.saveLocal();}
    catch(error){reportFileError(error);return false;}
  }
  const question=t('放弃当前文档的未保存修改？','Discard unsaved changes in the current document?');
  if(projectExplorer?.active){
    return projectExplorer.close(()=>!ask||!standaloneSession||standaloneSession.text===standaloneSession.savedSource||confirm(question));
  }
  const draft=currentDocumentText();
  const generation=documentGeneration;
  const sourceEditor=sourceView.editorView;
  const restoreSource=sourceEditor?.hasFocus;
  const choice=ask&&!draftIsSaved(draft)?await saveChangesDialog(filename):'discard';
  if(choice==='cancel'&&restoreSource&&sourceEditor===sourceView.editorView&&generation===documentGeneration){
    // A modal restores DOM focus before Chromium restores the editable range.
    sourceEditor.focus();
    const selection=document.getSelection();
    const {anchor,head}=sourceEditor.state.selection.main;
    const start=sourceEditor.domAtPos(anchor),end=sourceEditor.domAtPos(head);
    selection.setBaseAndExtent(start.node,start.offset,end.node,end.offset);
  }
  if(choice==='cancel'||!canLeaveDocument()||generation!==documentGeneration||draft!==currentDocumentText())return false;
  if(choice==='save')return await saveDocument(false,{duringReplacement:true})&&currentDocumentText()===savedSource;
  return true;
}
function currentDocumentText(){return sourceView.hidden?source():sourceView.value;}
function draftIsSaved(text){
  if(sharedDocument?.unconfirmed||sharing?.unsaved)return false;
  return text===savedSource || (sharedDocument?.saved && text===sourceView.value);
}
function useBlankDocumentSource(){
  documentAuthored=true;
  blankTitleGeneration=documentGeneration;
  titleContextCache=null;
  // A blank sheet has no authored bytes to round-trip. Let the regular
  // serializer own its first edits, including native composition.
  importedSource=null;
  importedSnapshot=null;
  projection=null;
  savedSource=source();
}
function newDocument(text=DEFAULT_DOCUMENT_SOURCE,suggestedName) {
  return withDocumentReplacement(()=>replaceWithNewDocument(text,suggestedName));
}
async function replaceWithNewDocument(text,suggestedName) {
  if(!await approveDocumentReplacement())return;
  loadNewDocument(text,suggestedName);
  startPage?.finish();
  if(text===DEFAULT_DOCUMENT_SOURCE)editor.view.focus();
  return true;
}
function loadNewDocument(text,suggestedName='lineae.tex') {
  if(!sourceView.hidden)setSourceMode(false,{focus:false});
  filename=suggestedName;fileHandle=null;hasSavedFile=false;
  standaloneKey=null;standaloneChoice='auto';preferenceError='';standaloneHadBom=false;
  load(text,true);
  if(text===DEFAULT_DOCUMENT_SOURCE)useBlankDocumentSource();
  selectGroup('home');
  sourceView.refresh();scheduleEngine();scheduleDesktopTitle();
}
function closeDocument(){
  return withDocumentReplacement(async()=>{
    if(projectExplorer.active)return projectExplorer.close();
    if(!await approveDocumentReplacement())return false;
    loadNewDocument(DEFAULT_DOCUMENT_SOURCE);
    return true;
  });
}
function reportFileError(error){
  const kind=({EncodingError:'encoding',NotFoundError:'missing',NotAllowedError:'permission',SecurityError:'permission'})[error?.name]??'read';
  const status=document.querySelector('#status');
  status.dataset.fileError=kind;
  const message=String(error?.message??error);
  if(startPage?.open)startPage.report(message);
  status.hidden=false;
  status.textContent=message;
}
function openDocument() {
  // A competing request was handled; do not launch a second fallback picker.
  return withDocumentReplacement(pickDocument).then(result=>result??true);
}
async function pickDocument() {
  let selected=false;
  try {
    const [handle]=await window.showOpenFilePicker({types:[{description:'LaTeX',accept:{'text/plain':['.tex']}}],multiple:false});
    selected=true;
    const file=await handle.getFile();
    await openStandalone(file,handle);
    return true;
  } catch(error) {
    if(selected){reportFileError(error);return true;}
    if(error?.name==='AbortError')return true;
    if(window.lineaeDesktop){
      reportFileError(error);
      return true;
    }
    console.warn(t('打开','Open'),error);
    if(!['SecurityError','NotAllowedError'].includes(error?.name)){
      reportFileError(error);
      return true;
    }
    return false;
  }
}
document.querySelector('#download').addEventListener('click',downloadProject);
const inputFilePicker=document.querySelector('#file');
let browsingForFile=false;
async function requestOpenDocument(){
  if(window.showOpenFilePicker&&await openDocument())return;
  if(replacingDocument||projectExplorer?.busy||!canLeaveDocument())return;
  browsingForFile=true;
  inputFilePicker.click();
}
document.querySelector('[data-tool=open]').onclick=requestOpenDocument;
window.addEventListener('beforeunload',event=>{
  try { if(draftIsSaved(currentDocumentText()))return; } catch {}
  event.preventDefault();
  event.returnValue='';
});
async function importSelectedFile(file,ask){
  try {await withDocumentReplacement(()=>openStandalone(file,null,ask));}
  catch(error){reportFileError(error);}
}
inputFilePicker.addEventListener('cancel',()=>{browsingForFile=false;});
inputFilePicker.addEventListener('change',event=>{
  const file=event.target.files[0];
  const ask=browsingForFile||Boolean(window.lineaeDesktop);
  browsingForFile=false;
  event.target.value='';
  if(file)void importSelectedFile(file,ask);
});
const completion=latexCompletion();

const formulaCommands = {
  frac: '\\frac{#?}{#?}', sqrt: '\\sqrt{#?}', sum: '\\sum',
  int: '\\int', intbody: '\\int\\mathord{\\placeholder{}}', lim: '\\lim', matrix: '\\begin{matrix}#?\\end{matrix}',
  pmatrix: '\\begin{pmatrix}#?\\end{pmatrix}', bmatrix: '\\begin{bmatrix}#?\\end{bmatrix}',
  Bmatrix: '\\begin{Bmatrix}#?\\end{Bmatrix}', vmatrix: '\\begin{vmatrix}#?\\end{vmatrix}',
  Vmatrix: '\\begin{Vmatrix}#?\\end{Vmatrix}',
  mathbf: '\\mathbf{x}', mathrm: '\\mathrm{x}', mathit: '\\mathit{x}',
  mathcal: '\\mathcal{x}', mathbb: '\\mathbb{x}', text: '\\text{x}',
  mathsf: '\\mathsf{x}', mathtt: '\\mathtt{x}', mathfrak: '\\mathfrak{x}', mathscr: '\\mathscr{x}',
  boldsymbol: '\\boldsymbol{x}', operatorname: '\\operatorname{}', op: '\\operatorname{}',
  leftparen: '\\left(\\placeholder{}\\right)', leftbracket: '\\left[\\placeholder{}\\right]',
  leftbrace: '\\left\\{\\placeholder{}\\right\\}', leftdot: '\\left.\\placeholder{}\\right|',
  rightparen: '\\left(\\placeholder{}\\right)', rightbracket: '\\left[\\placeholder{}\\right]',
  rightbrace: '\\left\\{\\placeholder{}\\right\\}', rightdot: '\\left|\\placeholder{}\\right.',
  overline: '\\overline{\\placeholder{}}', hat: '\\hat{\\placeholder{}}', vec: '\\vec{\\placeholder{}}', dot: '\\dot{\\placeholder{}}',
  partial: '\\partial', nabla: '\\nabla', prod: '\\prod', iint: '\\iint', oint: '\\oint',
  alpha: '\\alpha', beta: '\\beta', gamma: '\\gamma', delta: '\\delta', theta: '\\theta',
  lambda: '\\lambda', mu: '\\mu', pi: '\\pi', sigma: '\\sigma', omega: '\\omega',
  varepsilon: '\\varepsilon', varphi: '\\varphi', vartheta: '\\vartheta',
  Gamma: '\\Gamma', Delta: '\\Delta', Theta: '\\Theta', Lambda: '\\Lambda',
  Xi: '\\Xi', Pi: '\\Pi', Sigma: '\\Sigma', Phi: '\\Phi', Psi: '\\Psi', Omega: '\\Omega',
  infty: '\\infty', leq: '\\leq', geq: '\\geq', neq: '\\neq', times: '\\times',
  in: '\\in', notin: '\\notin', subset: '\\subset', subseteq: '\\subseteq',
  cup: '\\cup', cap: '\\cap', forall: '\\forall', exists: '\\exists',
  to: '\\to', rightarrow: '\\rightarrow', leftarrow: '\\leftarrow',
  sin: '\\sin', cos: '\\cos', tan: '\\tan', log: '\\log', ln: '\\ln',
  quad: '\\quad', qquad: '\\qquad',
  displaystyle: '\\displaystyle', textstyle: '\\textstyle', space: '\\space',
};
for (const name of mathSymbols) {
  if (/^[A-Za-z]+$/.test(name) && !(name in formulaCommands)) formulaCommands[name] = '\\' + name;
}
function insertDocumentMarker(type){
  const inserted=editor.chain().insertContent({type}).command(({tr})=>{
    // Block insertion replaces the initial empty paragraph. Keep a caret
    // position before the break while leaving the insertion caret after it.
    if(type==='pageBreak'&&tr.doc.firstChild?.type.name==='pageBreak'){
      tr.insert(0,editor.schema.nodes.paragraph.create());
    }
    // At the end of a document ProseMirror may leave the inserted atom
    // selected. Put the next keystroke into a paragraph in the same undo step.
    if(tr.selection.node?.type.name!==type)return true;
    const end=tr.selection.to,$end=tr.doc.resolve(end);
    if(!$end.nodeAfter?.isTextblock){
      const paragraph=editor.schema.nodes.paragraph;
      if(!$end.parent.canReplaceWith($end.index(),$end.index(),paragraph))return false;
      tr.insert(end,paragraph.create());
    }
    tr.setSelection(TextSelection.create(tr.doc,end+1));
    return true;
  }).run();
  if(inserted)editor.view.focus();
  return inserted;
}
const structureCommands = {
  appendix:()=>insertDocumentMarker('appendixStart'),
  chapter:()=>editor.chain().focus().setHeading({level:1}).updateAttributes('heading',{command:'chapter'}).run(),
  indent: () => { editor.view.focus(); return setParagraphIndent(editor,true); },
  noindent: () => { editor.view.focus(); return setParagraphIndent(editor,false); },
  par: () => editor.chain().focus().splitBlock().run(),
  newpage: () => insertDocumentMarker('pageBreak'),
  ...Object.fromEntries(Object.keys(theoremNames).map(kind=>[kind,()=>editor.chain().focus().wrapIn('theoremBlock',{kind}).run()])),
  section: () => editor.chain().focus().setHeading({ level: 1, command:null }).run(),
  subsection: () => editor.chain().focus().setHeading({ level: 2, command:null }).run(),
  subsubsection: () => editor.chain().focus().setHeading({ level: 3, command:null }).run(),
  itemize: () => editor.chain().focus().toggleBulletList().run(),
  enumerate: () => editor.chain().focus().toggleOrderedList().run(),
  table: () => insertDefaultTable(),
  quote: () => editor.chain().focus().toggleBlockquote().run(),
  hrule: () => editor.chain().focus().setHorizontalRule().run(),
  description: () => editor.chain().focus().insertContent({type:'descriptionList',content:[{type:'descriptionItem',attrs:{term:''},content:[{type:'paragraph'}]}]}).run(),
  toc: toggleDocumentContents,
  label: async () => {
    if (activeMath() || formulaAtSelection()) return editFormulaLabel();
    if(editor.isActive('heading')) {
      const value=await askText(t('标签键','Label key'),editor.getAttributes('heading').label??'');
      if(value!==null)editor.chain().focus().updateAttributes('heading',value?{label:value}:{label:null,labelSource:null}).run();
    } else {
      const value=await askText(t('标签键','Label key'));
      if(value)editor.chain().focus().insertContent({type:'label',attrs:{key:value}}).run();
    }
  },
  ref: async () => {
    const value=await askText(t('引用标签','Reference label'));
    if(value)editor.chain().focus().insertContent({type:'ref',attrs:{key:value}}).run();
  },
  eqref: async () => {
    const labels=projectReferenceLabels().filter(item=>item.kind==='equation');
    const value=labels.length?await chooseReference(labels):await askText(t('公式标签','Equation label'));
    if(value)editor.chain().focus().insertContent({type:'ref',attrs:{key:value,equation:true}}).run();
  },
  footnote:()=>startFootnote(false),
  includegraphics: insertDocumentImage,
  tableofcontents: () => insertDocumentMarker('tableOfContents'),
  title:()=>editMetadata('title',t('标题','Title')),
  author:()=>editMetadata('author',t('作者','Author')),
  date:()=>editMetadata('date',t('日期','Date')),
  textbf: () => editor.chain().focus().toggleBold().run(),
  textit: () => editor.chain().focus().toggleItalic().run(),
  emph: () => editor.chain().focus().toggleItalic().run(),
  textsl: () => editor.chain().focus().toggleItalic().run(),
  sout: () => editor.chain().focus().toggleStrike().run(),
  underline: () => editor.chain().focus().toggleMark('underline').run(),
  textsc: () => editor.chain().focus().toggleMark('smallcaps').run(),
  fbox: () => spaceOverlay.toggleBox(),
  find: () => documentFind.show(),
  input:()=>requestProjectInclude('input'),
  include:()=>requestProjectInclude('include'),
  ...applicationCommandActions(),
  importconfig: () => importConfig.click(),
  exportconfig: () => exportConfig.click(),
  textsuperscript: () => editor.chain().focus().toggleMark('superscript').run(),
  textsubscript: () => editor.chain().focus().toggleMark('subscript').run(),
  texttt: () => editor.chain().focus().toggleCode().run(),
};
const mathEnvironments = {};
const mathSlot = '\\placeholder{}';
const alignedRow = mathSlot + ' & ' + mathSlot;
for (const [environment, row] of Object.entries({
  align:alignedRow, alignat:alignedRow, flalign:alignedRow,
  eqnarray:mathSlot + ' & ' + mathSlot + ' & ' + mathSlot,
  gather:mathSlot, multline:mathSlot,
})) {
  for (const suffix of ['', '*']) {
    const name=environment+suffix;
    const columns=environment==='alignat' ? '{1}' : '';
    const build=content=>'\\begin{'+name+'}'+columns+content+'\\\\'+content+'\\end{'+name+'}';
    mathEnvironments[name]=()=>{
      if(!nativeParagraphFormattingActive())return insertMath(true,build(row));
      const latex=build(row.replaceAll(mathSlot,'').replaceAll(' ',''));
      const [block]=importBlocks(latex);
      return block?.type==='mathBlock'&&projectMath(latex).supported&&
        insertNativeDocumentBlock(editor.schema.nodeFromJSON(block),latex);
    };
  }
}
function showCommands(field=null,native=null) {
  const view=editor.view, origin=field??view.dom;
  const math=field?.matches('math-field')?field:null;
  const selection=math?structuredClone(math.selection):view.state.selection;
  const before=math?math.value:view.state.doc;
  // MathLive removes its painted caret on blur. Keep its offset in this field
  // so scrolling or translating the live paragraph also moves the menu.
  const reference=field??(selection.$head.depth?view.nodeDOM(selection.$head.before()):null)??origin;
  const bounds=reference.getBoundingClientRect();
  const anchor=field ? (math?.shadowRoot?.querySelector('.ML__caret,.ML__text-caret,.ML__latex-caret,.ML__selection')?.getBoundingClientRect()
    ??math?.shadowRoot?.querySelector('.ML__latex')?.getBoundingClientRect()??bounds) : view.coordsAtPos(selection.from);
  math?.setAttribute('data-lineae-command-open','');
  completion.open({
    origin,actions:completionActions(field,native),
    valid:()=>origin.isConnected && (native || (math?math.value:view.state.doc)===before),
    anchor:()=>{
      const rect=reference.getBoundingClientRect();
      return {left:rect.left+anchor.left-bounds.left,top:rect.top+anchor.top-bounds.top,bottom:rect.top+anchor.bottom-bounds.top};
    },
    focus:()=>{
      if(math){
        focusMathKeyboard(math);
        math.selection=selection;
      }else if(field)field.focus({preventScroll:true});
      else{
        if(!view.state.selection.eq(selection))view.dispatch(view.state.tr.setSelection(selection));
        view.focus();
      }
    },
    dismiss:()=>{
      if(math){
        math.removeAttribute('data-lineae-command-open');
        math.dispatchEvent(new Event('lineae-close-math-command'));
      }
    },
    literal:()=>{
      if(native?.insertTemplate)return native.insertTemplate('\\backslash');
      if(native==='text')return nativeTexPreview.insertLiteralText('\\');
      if(native==='math')return nativeTexPreview.runMathCommand('backslash');
      if(math)return insertLiveMath(math,'\\backslash');
      return editor.commands.insertContent({type:'text',text:'\\'});
    },
  });
}
function insertFormulaCommand(latex,field) {
  let selection=field && latex.includes('#?') ? field.selection.ranges.map(range=>field.getValue(range)).join('') : '';
  const fragment=latex.replaceAll('#?',()=>{
    const value=selection || '\\placeholder{}';
    selection='';
    return value;
  });
  if(field)insertLiveMath(field,fragment);
  else if(!mathInsertionBlocked())insertMath(false,fragment);
}
async function chooseMathDelimiters(field, rightFirst = false) {
  const selection = field && structuredClone(field.selection);
  const value = field?.value;
  if (field?.isConnected) {
    field.focus();
    // MathLive only paints a caret for a collapsed selection.
    if (selection.ranges.some(([start,end])=>start!==end)) {
      const position=field.position;
      field.selection={ranges:[[position,position]],direction:'forward'};
    }
  }
  const documentBefore = editor.state.doc;
  const anchor = field?.getBoundingClientRect() ?? editor.view.coordsAtPos(editor.state.selection.from);
  const pair = await readDelimiterPair(anchor, rightFirst, field?.closest('[data-math-view]'));
  if (!pair) {
    if (field?.isConnected && field.value===value && document.activeElement===field) field.selection=selection;
    if (document.activeElement === document.body) {
      if (field?.isConnected) field.focus(); else editor.view.focus();
    }
    return;
  }
  if (field?.isConnected) field.focus();
  else editor.view.focus();
  if (field) {
    if (!field.isConnected || field.value !== value) return;
    field.selection = selection;
    const content = selection.ranges.map(range => field.getValue(range)).join('');
    insertLiveMath(field, wrapMathWithDelimiters(pair, content));
  } else if (editor.state.doc === documentBefore) {
    insertMath(false, wrapMathWithDelimiters(pair, ''));
  }
}
function insertNativePageBreak(){
  return insertNativeDocumentBlock(editor.schema.nodes.pageBreak.create(),'\\newpage');
}
function insertNativeDirective(type,attrs){
  const block=editor.schema.nodes[type].create(attrs);
  return insertNativeDocumentBlock(block,serialize(block.toJSON()).trimEnd());
}
function toggleDocumentContents(){
  if(nativeParagraphFormattingActive())return insertNativeDirective('tableOfContents');
  if(editor.isActive('tableOfContents'))return editor.chain().focus().deleteSelection().run();
  return structureCommands.tableofcontents();
}
function insertNativeProseBlock(block,latex,preambleLines){
  const started=performance.now();
  const range=nativeTexPreview.verifiedTextRange();
  if(!range)return false;
  const [first,last]=range,{paragraph}=first;
  if(paragraph.heading||paragraph.tableCell||paragraph.container||paragraph.wrapped)return false;
  const target=nativeProsePosition(paragraph,first.local,last.local);
  if(!target)return false;
  const {state}=editor,{from:start,to:end}=target.range;
  const $start=state.doc.resolve(start),$end=state.doc.resolve(end);
  if(!$start.sameParent($end)||$start.parent.type.name!=='paragraph')return false;
  const parent=$start.parent,left=parent.content.cut(0,$start.parentOffset),right=parent.content.cut($end.parentOffset);
  const {start:fromRun,end:toRun}=target.range.endpoints;
  const collapsed=first.local===last.local;
  if(left.size&&(!collapsed||right.size)&&fromRun.marks?.length||
     right.size&&(!collapsed||left.size)&&toRun.marks?.length)return false;
  const nodes=[...(left.size?[parent.copy(left)]:[]),block,...(right.size?[parent.copy(right)]:[])];
  const tr=state.tr.replaceWith($start.before(),$end.after(),nodes);
  const blockPosition=$start.before()+(left.size?left.size+2:0);
  const table=block.type.name==='table';
  const selection=table?blockPosition+1:blockPosition+block.nodeSize;
  tr.setSelection(Selection.near(tr.doc.resolve(selection),table||right.size?1:-1));
  const {source,filePath:path}=paragraph,fragment=projectFileKind==='tex';
  const eol=parseDocument(source,{fragment})?.eol;
  if(!eol)return false;
  const blockEnd=paragraph.from16+paragraph.text.length;
  const from=!left.size?paragraph.from16:collapsed&&!right.size?blockEnd:first.docOffset;
  const to=collapsed?from:right.size?last.docOffset:blockEnd;
  const body=nativeBlockSource(block,latex,eol);
  const prefix=left.size?eol.repeat(nativeBracketDisplay(block,body)?1:2):'';
  const insert=prefix+body+(right.size?eol+eol:'');
  let draft=source.slice(0,from)+insert+source.slice(to),shift=0,change={from,to,insert};
  const rootId=target.composition?.rootId;
  const root=rootId&&rootId!==target.file.id?target.project.file(rootId).draft:source;
  const dependency=nativePackagePatch(root,latex,preambleLines);
  if(dependency===false)return false;
  let applied;
  if(target.composition){
    const drafts=new Map([[target.file.id,draft]]);
    if(dependency){
      const previous=drafts.get(rootId)??root;
      const updated=previous.slice(0,dependency.from)+dependency.insert+previous.slice(dependency.to);
      drafts.set(rootId,updated);
      if(rootId===target.file.id){draft=updated;shift=dependency.delta;}
    }
    applied=dispatchNativeProjectChange(state,tr,target.project,drafts);
  }else{
    const owner=projection?.blocks.find(entry=>entry.index===target.range.match.index&&entry.count===1&&
      entry.from<=from&&entry.to>=to);
    if(!owner)return false;
    // A multiline bracket display owns delimiter-edge EOLs, not MathLive
    // content. Its complete projection below proves the new block and its
    // neighbors; other blocks retain the direct fragment-node comparison.
    if(!nativeBracketDisplay(block,body)){
      const revised=parseDocument(draft.slice(owner.from,owner.to+draft.length-source.length),{fragment:true})?.blocks.flatMap(importBlocks);
      if(revised?.length!==nodes.length||revised.some((value,index)=>!state.schema.nodeFromJSON(value).eq(nodes[index])))return false;
    }
    if(dependency){
      shift=dependency.delta;
      draft=draft.slice(0,dependency.from)+dependency.insert+draft.slice(dependency.to);
      [change]=textPatch(source,draft);
    }
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment});
    applied=Boolean(projected&&dispatchNativeParagraphChange(state,tr,source,draft,change,projected));
  }
  if(applied)focusNativeBlockInsertion(block,draft,from+prefix.length+shift,path,fragment,Boolean(target.composition),started);
  return applied;
}
function focusNativeBlockInsertion(block,source,from,path,fragment,splitIncludes,started){
  if(block.type.name==='mathBlock'){
    const math=projectMath(block.attrs.latex);
    const firstCell=math.slots.find(slot=>slot.role==='cell'&&!slot.raw.length);
    const bracket=/^\\\[(?:\r\n|\r|\n)?/.exec(source.slice(from))?.[0];
    const opening=displayEnvironment(block.attrs.latex)?0:bracket?.length??2;
    if(firstCell)nativeTexPreview.preserveSourceCaret({source,path,offset:from+opening+firstCell.from16},started,'math');
    return;
  }
  if(block.type.name!=='table')return;
  // Typing immediately after tabbing through the grid is its own undo step.
  editor.view.dispatch(closeHistory(editor.state.tr));
  const firstCell=projectMixedDocument(source,{fragment,filePath:path,splitIncludes})?.paragraphs
    .find(({tableCell})=>tableCell?.from16===from);
  if(firstCell)nativeTexPreview.preserveSourceCaret({source,path,offset:firstCell.from16},started,'text');
}
function completionActions(completionField,completionNative) {
  if(completionNative?.insertTemplate){
    const actions={};
    for(const [name,latex] of Object.entries(formulaCommands)){
      if(!nativeMathCommandNames.includes(name)&&name!=='intbody')continue;
      const template=/^\\(?:o?i{1,3}nt|sum|prod)$/.test(latex)?latex+'{}':
        latex.replaceAll('#?','').replaceAll('\\mathord{\\placeholder{}}','{}').replaceAll('\\placeholder{}','');
      actions[name]=()=>completionNative.insertTemplate(template);
    }
    return actions;
  }
  if(completionNative==='math')return {
    ...Object.fromEntries([...nativeMathCommandNames,'left','right','newline'].map(name=>[
      name,()=>nativeTexPreview.runMathCommand(name==='newline'?'enterLine':name),
    ])),
    label:editFormulaLabel,
    displaystyle:()=>nativeTexPreview.runMathCommand('toggleDisplayStyle'),
  };
  if(completionNative==='text'){
    const actions={
      footnote:()=>startFootnote(true),
      quad:()=>insertNativeInlineNode('textCommand',{name:'quad'}),
      qquad:()=>insertNativeInlineNode('textCommand',{name:'qquad'}),
      chapter:()=>runNativeTextStructure('setHeading',{level:1,command:'chapter'}),
      ...Object.fromEntries(['section','subsection','subsubsection'].map((command,index)=>
        [command,()=>runNativeTextStructure('setHeading',{level:index+1,command})])),
      itemize:()=>runNativeTextStructure('toggleBulletList'),
      enumerate:()=>runNativeTextStructure('toggleOrderedList'),
      description:()=>editNativeDescription(false),
      descriptionterm:()=>editNativeDescription(true),
      indent:()=>updateSelectedParagraphs(indentationAttributes(editor.getAttributes('paragraph'),true)),
      noindent:()=>updateSelectedParagraphs(indentationAttributes(editor.getAttributes('paragraph'),false)),
      quote:()=>runNativeTextStructure('toggleBlockquote'),
      ...Object.fromEntries(Object.keys(theoremNames).map(kind=>
        [kind,()=>runNativeTextStructure('wrapIn','theoremBlock',{kind})])),
      appendix:()=>insertNativeDirective('appendixStart'),
      hrule:()=>insertNativeDirective('horizontalRule'),
      toc:()=>insertNativeDirective('tableOfContents'),
      tableofcontents:()=>insertNativeDirective('tableOfContents'),
      lstlisting:editCodeBlockLanguage,
      includegraphics:()=>insertDocumentImage(true),
      ref:()=>nativeInlineCommand('ref'),
      eqref:()=>nativeInlineCommand('ref',true),
      fbox:()=>runNativeTextCommand('toggleBox'),
      textcircled:()=>runNativeTextCommand('toggleCircled'),
      cite:()=>nativeInlineCommand('cite'),
      lipsum:async()=>{
        const document=editor.state.doc;
        const range=await askText(t('段落范围','Paragraph range'),'1-7');
        if(!range||!/^\d+(?:-\d+)?$/.test(range)||editor.state.doc!==document)return false;
        const [first,last=first]=range.split('-').map(Number);
        if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<1||last<first)return false;
        return insertNativeInlineNode('lipsum',{range});
      },
      togglemarker:()=>runNativeTextCommand('toggleContextMarker'),
      multicols:()=>runNativeTextStructure('wrapIn','multiColumn',{count:2}),
      'multicols*':()=>runNativeTextStructure('wrapIn','multiColumn',{count:2,starred:true}),
      title:structureCommands.title,
      author:structureCommands.author,date:structureCommands.date,
      table:insertNativeTableFromProse,tabular:insertNativeTableFromProse,newpage:insertNativePageBreak};
    if(documentClassFromSource(documentParts.start)==='book'){
      for(const matter of ['front','main','back'])
        actions[matter+'matter']=()=>insertNativeDirective('matterStart',{matter});
    }
    if(projectExplorer?.active){actions.input=structureCommands.input;actions.include=structureCommands.include;}
    const input=completionField;
    return Object.fromEntries(Object.entries(actions).map(([name,action])=>[name,async()=>{
      if(!nativeTexPreview.useTextSelection()&&!(canStartNativeText()&&nativeTexPreview.hasNativeTextFocus()))return;
      try{await action();}
      catch(error){sourceView.error(error?.message??String(error));}
      if(!nativeTexPreview.editingMetadata?.()&&input.isConnected&&input.closest('#native-tex-preview')?.dataset.editing==='true')input.focus({preventScroll:true});
    }]));
  }
  if (!completionField) {
    const actions={footnote:structureCommands.footnote};
    for (const name of Object.keys(textCommands)) actions[name] = () => insertTextCommand(name);
    Object.assign(actions,structureCommands);
    actions.togglemarker = () => shortcutActions.editor.toggleContextMarker();
    actions.indentitem = () => indentListItem(editor);
    actions.outdentitem = () => editor.chain().focus().liftListItem('listItem').run();
    return actions;
  }
  const actions = Object.fromEntries(Object.entries(formulaCommands).map(([name, latex]) =>
    [name, () => insertFormulaCommand(latex,completionField)]));
  actions.left = () => chooseMathDelimiters(completionField);
  actions.right = () => chooseMathDelimiters(completionField, true);
  actions.label = editFormulaLabel;
  actions.textasciicircum = () => insertLiveMath(completionField,'\\text{ˆ}');
  if (completionField.closest('.math-display')) actions.newline = () => completionField.dispatchEvent(new Event('lineae-math-newline'));
  for(const name of Object.keys(mathFontStyles)) actions[name]=()=>{
    editor.view.dispatch(closeHistory(editor.state.tr));
    applyMathFont(completionField,name);
  };
  actions.displaystyle=()=>{
    editor.view.dispatch(closeHistory(editor.state.tr));
    toggleDisplayStyle(completionField);
  };
  return actions;
}
paper.addEventListener('lineae-math-command', event => showCommands(event.detail.field));
const literalFences = { '(': '(', ')': ')', '[':'[', ']':']', '{':'\\{', '}':'\\}', '|':'\\vert' };
function armLiteralFence(field) {
  if (!field) return;
  field.focus();
  const controller = new AbortController();
  const options = { signal:controller.signal, capture:true };
  field.addEventListener('blur',()=>controller.abort(),options);
  field.addEventListener('keydown',event=>{
    if (event.key === 'Escape') { controller.abort(); return; }
    if (['Shift','Alt','Control','Meta'].includes(event.key)) return;
    controller.abort();
    const fence=literalFences[event.key];
    if (!fence || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault(); event.stopImmediatePropagation();
    insertLiveMath(field,fence);
  },options);
}
function runMathShortcut(command, field, event) {
  if (['palette','nextSlot','previousSlot','enterLine','eraseObject'].includes(command)) {
    const detail={command,backward:event.key!=='Delete',handled:false};
    field.dispatchEvent(new CustomEvent('lineae-math-builtin',{detail}));
    return detail.handled;
  }
  if (event.repeat && !['undo','redo','leaveEnvironment','superscript','subscript'].includes(command)) return;
  switch (command) {
    case 'undo': case 'redo': applyEditorHistory(command,field); return;
    case 'superscript': field.executeCommand('moveToSuperscript'); return;
    case 'subscript': field.executeCommand('moveToSubscript'); return;
    case 'leaveEnvironment': field.dispatchEvent(new Event('lineae-leave-math-environment')); return;
    case 'leaveFormula': field.dispatchEvent(new Event('lineae-leave-formula')); return;
    case 'leaveFile': if(projectPresentation?.canExitFile(field)){field.dispatchEvent(new Event('lineae-leave-formula'));return projectPresentation.exitFile();}return !!projectExplorer?.active;
    case 'addRow': if (!fillMatrixAxis(field,'row')) editTableAxis('row'); return;
    case 'addColumn': if (!fillMatrixAxis(field,'column')) editTableAxis('column'); return;
    case 'literalFence': armLiteralFence(field); return;
    case 'toggleDisplayStyle': toggleDisplayStyle(field); return;
    case 'left': case 'right': chooseMathDelimiters(field,command==='right'); return;
  }
  const selected = field.selection.ranges.map(range => field.getValue(range)).join('');
  const slot = '\\placeholder{}';
  if (matrixEnvironments.has(command)) insertLiveMath(field, matrixSource(command,selected || slot));
  else if (command==='frac') insertLiveMath(field, `\\frac{${selected || slot}}{${slot}}`);
  else if (command==='sqrt') insertLiveMath(field, `\\sqrt{${selected || slot}}`);
  else if (command==='indexedRoot') insertLiveMath(field, `\\sqrt[${slot}]{${selected || slot}}`);
  else if (isMathOperatorWithBody(command)) {
    insertLiveMath(field, `\\${command}\\mathord{${selected || slot}}`);
  }
  else insertLiveMath(field, '\\'+command);
}
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || editor.view.composing) return;
  if (!editor.state.storedMarks?.some(mark => mark.type.name === 'boxed')) return;
  editor.view.dispatch(editor.state.tr.removeStoredMark(editor.schema.marks.boxed));
}, true);

const footer=document.createElement('footer');footer.className='document-status';
const statusItems=document.createElement('div');statusItems.className='document-status-items';
documentStatus=installDocumentStatus({editor,sourceView,paper:documentPage,main:paperScrollPane,
  getNative:()=>nativeTexPreview,getFolio:()=>desktopFolio?.state});
const saveProgress=document.createElement('span');
saveProgress.className='document-status-save';
saveProgress.setAttribute('role','status');
saveProgress.hidden=true;
const zoomControls=document.createElement('div');
zoomControls.className='document-zoom';
const zoom=document.createElement('input');zoom.type='range';zoom.min='50';zoom.max='300';zoom.value='100';zoom.id='document-zoom';
const percent=document.createElement('output');
percent.setAttribute('for','document-zoom');
const zoomOut=document.createElement('button');zoomOut.type='button';zoomOut.textContent='−';
const zoomIn=document.createElement('button');zoomIn.type='button';zoomIn.textContent='+';
for(const [button,delta] of [[zoomOut,-5],[zoomIn,5]]){
  button.addEventListener('mousedown',event=>event.preventDefault());
  button.addEventListener('click',()=>{setZoom(Number(zoom.value)+delta);saveZoom();});
}
zoomControls.append(zoomOut,zoom,zoomIn,percent);
const themeButton=document.createElement('button');
themeButton.type='button';themeButton.className='theme-toggle';
themeButton.addEventListener('mousedown',event=>event.preventDefault());
themeButton.addEventListener('click',()=>{
  const next={light:'dark',dark:'system',system:'light'}[theme.getPreference()];
  config.updateInterface({theme:next});
  theme.set(next);updateThemeButton();
});
function updateThemeButton(){
  const label={light:['浅色','Light'],dark:['深色','Dark'],system:['跟随系统','System']}[theme.getPreference()];
  const description=t('主题：','Theme: ')+t(label[0],label[1]);
  themeButton.setAttribute('aria-label',description);
  themeButton.dataset.tooltipZh='主题：'+label[0];
  themeButton.dataset.tooltipEn='Theme: '+label[1];
  themeButton.replaceChildren(icon({light:'sun',dark:'moon',system:'system'}[theme.getPreference()]));
}
const modes = document.createElement('div');
modes.className = 'tex-modes';
modes.setAttribute('role','group');
const [bodyButton,sourceButton,splitButton] = ['body','source','split'].map(mode => {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.sourceMode = mode;
  // Transfer focus directly to CodeMirror, without an intermediate blur
  // on the mode button that would drop the document caret before parking.
  button.addEventListener('mousedown',event=>{
    if(desktopFolio?.active)event.preventDefault();
    if(event.button===0&&mode!=='body'&&sourceView.hidden&&editor.view.hasFocus()&&!editor.view.composing)
      event.preventDefault();
  });
  button.onclick = () => {
    if(desktopFolio?.active)return desktopFolio.command('mode',mode==='body'?'paper':mode);
    if (projectExplorer?.previewKind) {
      if (mode==='source' && projectExplorer.previewKind==='source') { projectExplorer.focusPreview(); return; }
      projectExplorer.dismissPreview();
    }
    if (projectFileKind==='bib' && mode!=='source') return;
    const fromDocument = sourceView.hidden;
    setSourceMode(mode!=='body');
    if (mode!=='body') sourceView.setSplit(mode==='split',{preserveDocumentScroll:fromDocument && mode==='split'});
    if (projectExplorer?.active) projectWorkspace.select(mode,projectFileKind);
  };
  modes.append(button);
  return button;
});
modes.addEventListener('keydown', event => {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault();
  const buttons=[bodyButton,sourceButton,splitButton];
  const index=buttons.indexOf(document.activeElement);
  const next=event.key==='Home'?0:event.key==='End'?2:(index+(event.key==='ArrowRight'?1:2))%3;
  buttons[next].click(); buttons[next].focus();
});
function updateSourceButton() {
  const preview = projectExplorer?.previewKind;
  if(sourceView.hidden)documentPage.inert=false;
  for (const [key, group] of Object.entries(groups)) {
    if (key !== 'files') group.inert = Boolean(preview);
  }
  modes.setAttribute('aria-label', t('编辑模式','Editing mode'));
  bodyButton.textContent = t('正文','Document');
  sourceButton.textContent = t('源码','Source');
  bodyButton.dataset.short = t('正文','Doc');
  sourceButton.dataset.short = t('源码','Src');
  splitButton.textContent = t('分栏','Split');
  splitButton.dataset.short = t('分栏','Split');
  showViewMode(desktopFolio?.state?.view??preview??(sourceView.hidden?'paper':sourceView.split?'split':'source'));
  sourceToolbar?.refresh();
  metaBar.inert = !sourceView.hidden;
  sourceView.refresh();
  documentStatus.schedule();
}
function showViewMode(view){
  bodyButton.setAttribute('aria-pressed',String(view==='paper'));
  sourceButton.setAttribute('aria-pressed',String(view==='source'));
  splitButton.setAttribute('aria-pressed',String(view==='split'));
}
let continueTablesButton;
function updateContinueTablesButton(){
  if(!continueTablesButton)return;
  const enabled=typesetPagination?.getTableContinuation();
  continueTablesButton.textContent=enabled?t('续表 开','Continue on'):t('续表 关','Continue off');
  continueTablesButton.setAttribute('aria-pressed',String(enabled));
  continueTablesButton.dataset.tooltipZh=enabled?'超过一页的表格自动拆分并重复表头':'表格不自动拆分';
  continueTablesButton.dataset.tooltipEn=enabled?'Split long tables across pages and repeat the header':'Keep long tables as one block';
}
const paginationButton=document.createElement('button');
paginationButton.type='button';paginationButton.className='pagination-toggle';
paginationButton.addEventListener('mousedown',event=>event.preventDefault());
paginationButton.addEventListener('click',()=>{
  if(!nativeTexPreview?.togglePagePresentation?.())typesetPagination?.toggle();
  updatePaginationButton();
});
function updatePaginationButton(){
  const nativeMode=nativeTexPreview?.pagePresentation?.();
  const pages=(nativeMode??typesetPagination?.getMode())==='pages';
  paginationButton.textContent=pages?t('分页','Pages'):t('连续流','Continuous');
  paginationButton.dataset.mode=pages?'pages':'flow';
  paginationButton.setAttribute('aria-pressed',String(pages));
  paginationButton.dataset.tooltipZh=nativeMode?(pages?'连续显示原生页面':'显示原生页边界'):(pages?'切换到连续流预览':'切换到分页预览');
  paginationButton.dataset.tooltipEn=nativeMode?(pages?'Show native pages continuously':'Show native page boundaries'):
    (pages?'Switch to continuous flow':'Switch to paginated pages');
  documentStatus.schedule();
}
function scale() {
  if(desktopFolio?.active)return;
  const value=Number(zoom.value);
  documentPage.style.zoom=value/100;
  if(sourceView.split)sourceView.setPreviewZoom(value);
  nativeTexPreview?.setDocumentZoom?.(value);
  showZoom(value);
  documentStatus.schedule();
}
function showZoom(value){
  zoom.value=String(value);
  percent.textContent=zoom.value+'%';
  zoomOut.disabled=value<=Number(zoom.min);
  zoomIn.disabled=value>=Number(zoom.max);
}
window.addEventListener('resize',scale);
let documentZoom=config.value.interface.zoom,splitZoom=100;
let wheelZoom = documentZoom;
function syncViewZoom(){
  setZoom(sourceView.split?splitZoom:documentZoom);
}
let zoomSaveTimer;
zoom.value = String(wheelZoom);
function saveZoom() {
  clearTimeout(zoomSaveTimer);
  if(desktopFolio?.active)return;
  const value = Number(zoom.value);
  if (!sourceView.split && value !== config.value.interface.zoom) config.updateInterface({zoom:value});
}
function setZoom(value) {
  if(desktopFolio?.active){
    desktopFolio.command('zoom',Math.round(Math.max(50,Math.min(300,value))));
    return;
  }
  wheelZoom = Math.max(50, Math.min(300, value));
  if(sourceView.split)splitZoom=wheelZoom;else documentZoom=wheelZoom;
  zoom.value = String(Math.round(wheelZoom));
  scale();
}
zoom.addEventListener('input', () => setZoom(Number(zoom.value)));
zoom.addEventListener('change',saveZoom);
function leaveTextEnvironment() {
  if(projectExplorer?.active && exitProjectHeading(editor))return true;
  if (editor.isActive('codeBlock')) return exitCode(editor.state,editor.view.dispatch);
  if (editor.isActive('code')) return editor.commands.unsetCode();
  for (const mark of ['boxed','smallcaps','superscript','subscript','bold','italic','underline','strike']) {
    if (!editor.isActive(mark)) continue;
    return editor.chain().focus().extendMarkRange(mark).command(({tr}) => {
      tr.setSelection(tr.selection.constructor.near(tr.doc.resolve(tr.selection.to)));
      tr.removeStoredMark(editor.schema.marks[mark]);
      return true;
    }).unsetMark(mark).run();
  }
  const { $from }=editor.state.selection;
  for (let depth=$from.depth; depth>0; depth--) {
    if (!['blockquote','theoremBlock','bulletList','orderedList','descriptionList','table'].includes($from.node(depth).type.name)) continue;
    const after=$from.after(depth);
    const tr=editor.state.tr;
    if (!tr.doc.resolve(after).nodeAfter) tr.insert(after,editor.schema.nodes.paragraph.create());
    tr.setSelection(Selection.near(tr.doc.resolve(after),1));
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
    return true;
  }
  return false;
}
function leaveAllTextEnvironments() {
  if (editor.isActive('codeBlock')) return exitCode(editor.state,editor.view.dispatch);
  const { $from }=editor.state.selection;
  let outerDepth=0;
  for (let depth=1; depth<=$from.depth; depth++) {
    if (['blockquote','theoremBlock','bulletList','orderedList','descriptionList','table'].includes($from.node(depth).type.name)) outerDepth=depth;
  }
  if (!outerDepth) return leaveTextEnvironment();
  const after=$from.after(outerDepth);
  const tr=editor.state.tr;
  if (!tr.doc.resolve(after).nodeAfter) tr.insert(after,editor.schema.nodes.paragraph.create());
  tr.setSelection(Selection.near(tr.doc.resolve(after),1));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return true;
}
function formulaAtSelection() {
  let { selection } = editor.state;
  const domSelection = window.getSelection();
  if (domSelection?.isCollapsed && editor.view.dom.contains(domSelection.anchorNode)) {
    const position = editor.view.posAtDOM(domSelection.anchorNode, domSelection.anchorOffset);
    if (position >= 0 && !selection.node) selection = { empty:true, $from:editor.state.doc.resolve(position) };
  }
  const { $from } = selection;
  const math = node => ['math','mathBlock'].includes(node?.type.name);
  if (math(selection.node)) return { position:selection.from, start:true };
  if (!selection.empty) return null;
  if (math($from.nodeAfter)) return { position:$from.pos, start:true };
  if (math($from.nodeBefore)) return { position:$from.pos-$from.nodeBefore.nodeSize, start:false };
  if ($from.depth === 1) {
    const before = editor.state.doc.resolve($from.before());
    const after = editor.state.doc.resolve($from.after());
    if (!$from.parentOffset && math(before.nodeBefore)) return { position:before.pos-before.nodeBefore.nodeSize, start:false };
    if ($from.parentOffset === $from.parent.content.size && math(after.nodeAfter)) return { position:after.pos, start:true };
  }
  return null;
}
function editMathAtSelection() {
  const target=formulaAtSelection();
  const field=target && editor.view.nodeDOM(target.position)?.querySelector('math-field');
  if (!field) return false;
  focusMathKeyboard(field);
  field.executeCommand('moveToMathfieldEnd');
  return true;
}
function selectedParagraphPositions() {
  const { selection } = editor.state;
  const positions = [];
  if (selection.empty) {
    for (let depth = selection.$from.depth; depth > 0; depth--) {
      if (selection.$from.node(depth).type.name === 'paragraph') {
        positions.push(selection.$from.before(depth));
        break;
      }
    }
  } else {
    editor.state.doc.nodesBetween(selection.from,selection.to,(node,position) => {
      if (node.type.name !== 'paragraph') return true;
      positions.push(position);
      return false;
    });
  }
  return [...new Set(positions)];
}
function updateSelectedParagraphs(attributes) {
  if(nativeParagraphFormattingActive())return runNativeTextStructure('updateAttributes','paragraph',attributes);
  const positions = selectedParagraphPositions();
  if (!positions.length) return false;
  const transaction = editor.state.tr;
  for (const position of positions) {
    const node = transaction.doc.nodeAt(position);
    if (node?.type.name === 'paragraph') {
      transaction.setNodeMarkup(position,undefined,{...node.attrs,...attributes});
    }
  }
  if (!transaction.docChanged) return false;
  editor.view.dispatch(transaction);
  editor.view.focus();
  return true;
}
function setTableColumnAlignment(align){
  if(!isInTable(editor.state)||!['left','center','right'].includes(align))return false;
  const rect=selectedRect(editor.state);
  if(rect.right-rect.left!==1&&!(editor.state.selection instanceof CellSelection&&rect.left+1===rect.right))
    return false;
  const columns=alignTableColumn(tableColumnPreamble(rect.table),rect.left,align);
  if(!columns)return false;
  const changed=setTableColumns(columns,{preserveAlign:true,columnAlign:{index:rect.left,align}});
  editor.view.focus();
  return changed;
}
function setParagraphAlignment(align) {
  const { selection }=editor.state;
  if (align==='justify' && (editor.isActive('table') ||
      (selection instanceof NodeSelection && ['table','documentImage'].includes(selection.node.type.name)))) return false;
  if (selection instanceof NodeSelection && selection.node.type.name==='table') {
    editor.view.dispatch(editor.state.tr.setNodeMarkup(selection.from,undefined,{
      ...selection.node.attrs,align,tableOffset:null,
    }));
    editor.view.focus();
    return true;
  }
  if (editor.isActive('table')) {
    if(selection.isRowSelection?.()&&selection.isColSelection?.())
      return editor.chain().focus(undefined,{scrollIntoView:false}).updateAttributes('table',{align,tableOffset:null}).run();
    return setTableColumnAlignment(align);
  }
  if (selection instanceof NodeSelection && selection.node.type.name==='documentImage') {
    editor.view.dispatch(editor.state.tr.setNodeMarkup(selection.from,undefined,{
      ...selection.node.attrs,align,centered:align==='center',
    }));
    editor.view.focus();
    return true;
  }
  if (!editor.isActive('paragraph')) return false;
  return updateSelectedParagraphs({align});
}
function indentSelectedParagraph(direction) {
  if(nativeParagraphFormattingActive()){
    if(editor.isActive('listItem')){
      if(direction>0&&!canIndentList(editor,listItemLevelAt))return false;
      return runNativeTextStructure(direction>0?'sinkListItem':'liftListItem','listItem');
    }
    return updateSelectedParagraphs(indentationAttributes(editor.getAttributes('paragraph'),direction>0));
  }
  if (editor.isActive('listItem')) {
    return direction > 0
      ? indentListItem(editor)
      : editor.chain().focus().liftListItem('listItem').run();
  }
  return setParagraphIndent(editor,direction > 0);
}
function insertMultiColumn(count=2,starred=false) {
  if(nativeParagraphFormattingActive())return count>1 && runNativeTextStructure('wrapIn','multiColumn',{count,starred});
  return setColumnSelection(editor,count,starred);
}
function updateSelectedImageAttrs(patch){
  const selection=editor.state.selection;
  if(selection instanceof NodeSelection&&selection.node.type.name==='subfigures'){
    const allowed=['placement','fixed','caption','captionEnabled','captionNumbered','label'];
    const clean=Object.fromEntries(Object.entries(patch).filter(([key,value])=>value!==undefined&&allowed.includes(key)));
    if(Object.entries(clean).every(([key,value])=>selection.node.attrs[key]===value))return false;
    editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(selection.from,undefined,{...selection.node.attrs,...clean}));
    const updated=editor.state.doc.nodeAt(selection.from);
    if(updated?.type.name==='subfigures'){
      imagePanel?.setValues?.({...updated.attrs,figure:true,centered:true,align:'center'});
      imagePanel?.setPath?.(t(updated.childCount+' 张子图',updated.childCount+' subfigures'));
      imagePanel?.setGroupMode?.(true);
    }
    return true;
  }
  if(imageSelection===null)return false;
  const current=editor.state.doc.nodeAt(imageSelection);
  if(current?.type.name!=='documentImage')return false;
  const clean=Object.fromEntries(Object.entries(patch).filter(([,value])=>value!==undefined));
  if(Object.entries(clean).every(([key,value])=>current.attrs[key]===value))return false;
  editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(imageSelection,undefined,{...current.attrs,...clean}));
  const updated=editor.state.doc.nodeAt(imageSelection);
  if(updated?.type.name==='documentImage')imagePanel?.setValues?.(updated.attrs);
  return true;
}
function sortParagraphs(mode) {
  if(nativeTexPreview.hasNativeTextFocus?.())return sortNativeParagraphs(mode);
  const { from,to }=editor.state.selection;
  const items=[];
  editor.state.doc.forEach((node,offset) => {
    const end=offset+node.nodeSize;
    if (end<=from || offset>=to) return;
    items.push({node,offset});
  });
  if (items.length<2 || items.some(item=>item.node.type.name!=='paragraph')) return false;
  const sorted=sortedParagraphs(items,mode);
  if (sorted.every((item,index) => item===items[index])) return false;
  const first=items[0].offset;
  const last=items.at(-1).offset+items.at(-1).node.nodeSize;
  editor.view.dispatch(editor.state.tr.replaceWith(first,last,sorted.map(item=>item.node)).scrollIntoView());
  editor.view.focus();
  return true;
}
function sortNativeParagraphs(mode){
  const spans=nativeTexPreview.verifiedProseSpan();
  const origin=spans[0]?.paragraph;
  if(!origin||spans.length<2||spans.some(({paragraph})=>!paragraph||paragraph.heading||paragraph.container||
    paragraph.tableCell||paragraph.source!==origin.source||paragraph.filePath!==origin.filePath||
    paragraph.occurrence!==origin.occurrence))return false;
  const positions=spans.map(({paragraph,from,to})=>nativeProsePosition(paragraph,from,to));
  if(positions.some(position=>!position))return false;
  const byPosition=new Map();
  forEachNativeDocumentBlock('paragraph',(node,offset,block,path,source,base)=>{
    if(positions[0].project&&path!==origin.filePath||source!==origin.source||block?.count!==1||!block.editable)return;
    const raw=block.raw.trim();
    if(raw===serialize(node.toJSON()).trim())byPosition.set(offset,{node,raw,offset,
      from:base+block.from+block.raw.length-block.raw.trimStart().length,to:base+block.from+block.raw.trimEnd().length});
  });
  const items=positions.map(({range})=>byPosition.get(range.match.offset));
  const {source}=origin;
  if(items.some((item,index)=>!item||index>0&&(items[index-1].offset+items[index-1].node.nodeSize!==item.offset||
    !/^[ \t]*(?:\r?\n[ \t]*){2,}$/.test(source.slice(items[index-1].to,item.from)))))return false;
  const sorted=sortedParagraphs(items,mode);
  if(sorted.every((item,index)=>item===items[index]))return false;
  const start=items[0].offset,end=items.at(-1).offset+items.at(-1).node.nodeSize;
  const {state}=editor;
  const tr=state.tr.replaceWith(start,end,sorted.map(item=>item.node));
  const draft=items.reduceRight((text,item,index)=>text.slice(0,item.from)+sorted[index].raw+text.slice(item.to),source);
  const {composition,project,file}=positions[0];
  if(composition)return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]));
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  return Boolean(projected&&dispatchNativeParagraphChange(state,tr,source,draft,textPatch(source,draft)[0],projected));
}
function zoomByKeyboard(amount, {source}={}) {
  if(source)return false;
  setZoom(Number(zoom.value)+amount);
  saveZoom();
}
function resetPageZoom({source}={}) {
  if(source)return false;
  setZoom(100);
  saveZoom();
}
const shortcutActions = {
  global: {
    save: (_context,event) => { if (!event.repeat) saveDocument(); },
    filePage: () => {toolbarController.show();selectGroup('files');},
    open: () => requestOpenDocument(),
    browse: () => requestOpenDocument(),
    newDocument: () => newDocument(),
    closeDocument: () => window.lineaeDesktop ? closeDocument() : false,
    saveAs: () => saveDocument(true),
    newProject: () => document.querySelector('#project-new')?.click(),
    openProject: () => document.querySelector('#project-open')?.click(),
    toggleFiles: () => document.querySelector('#project-toggle')?.click(),
    saveAll: (_context,event) => projectExplorer?.active ? (event.repeat || projectExplorer.save({all:true})) : false,
    closeProject: (_context,event) => projectExplorer?.active ? (event.repeat || projectExplorer.close()) : false,
    refreshProject: () => projectExplorer?.active ? projectExplorer.refresh() : false,
    searchProject: () => projectExplorer?.active ? projectExplorer.showSearch() : false,
    editProjectIncludes: () => projectExplorer?.active ? projectExplorer.showIncludes() : false,
    showOutline: () => projectExplorer.showOutline(),
    managePackages: () => modulesGroup.querySelector('[aria-controls=package-manager]').click(),
    manageDefinitions: () => modulesGroup.querySelector('[aria-controls=custom-commands]').click(),
    manageBibliography: () => modulesGroup.querySelector('[aria-controls=bibliography-manager]').click(),
    documentMode: () => bodyButton.click(),
    sourceMode: () => sourceButton.click(),
    splitMode: () => splitButton.click(),
    settings: () => settingsPanel.show(),
    toggleRibbon: () => document.querySelector('#toolbar-collapse')?.click(),
    shortcutPriority: (_context,event) => event.repeat ? true : shortcutPriority.toggle(),
    formattingMarks: () => formattingMarks.click(),
    zoomIn: context => zoomByKeyboard(10,context),
    zoomOut: context => zoomByKeyboard(-10,context),
    zoomReset: resetPageZoom,
  },
  editor: {
    insertDisplayMath: () => insertMath(true),
    insertInlineMath: () => insertMath(),
    insertEquation,
    insertCases,
    dollar: (_context,event) => {
      if(event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey)return 'native';
      insertMath();
    },
    toggleBox: () => spaceOverlay.toggleBox(),
    editMath: editMathAtSelection,
    alignLeft: () => setParagraphAlignment('left'),
    alignRight: () => setParagraphAlignment('right'),
    alignCenter: () => setParagraphAlignment('center'),
    find: documentFind.show,
    leaveEnvironment: leaveTextEnvironment,
    leaveAllEnvironments: leaveAllTextEnvironments,
    leaveFile:()=>projectPresentation?.exitFile()??false,
    toggleContextMarker: () => {
      const target=nextContextMarker(editor.state.selection.$from);
      if(!target)return false;
      editor.view.dispatch(editor.state.tr.setNodeMarkup(target.position,undefined,{...target.node.attrs,...target.attrs}));
      return true;
    },
    ignoreBrowserZoomReset: resetPageZoom,
    literalBacktick: () => editor.commands.insertContent('`'),
    undo: undoDocument,
    redo: redoDocument,
    toggleBold: () => editor.commands.toggleBold(),
    toggleItalic: () => editor.commands.toggleItalic(),
    toggleUnderline: () => editor.commands.toggleMark('underline'),
    toggleSmallCaps: () => editor.commands.toggleMark('smallcaps'),
    toggleStrike: () => editor.commands.toggleStrike(),
    toggleCode: () => editor.commands.toggleCode(),
    clearFormatting: () => editor.commands.unsetAllMarks(),
    toggleCodeBlock: () => editor.commands.toggleCodeBlock(),
    toggleBlockquote: () => editor.commands.toggleBlockquote(),
    toggleBulletList: () => editor.commands.toggleBulletList(),
    toggleOrderedList: () => editor.commands.toggleOrderedList(),
    paragraph: () => editor.commands.setParagraph(),
    section: () => editor.commands.toggleHeading({level:1,command:null}),
    subsection: () => editor.commands.toggleHeading({level:2,command:null}),
    subsubsection: () => editor.commands.toggleHeading({level:3,command:null}),
    hardBreak: () => editor.commands.setHardBreak(),
    toggleSuperscript: () => editor.commands.toggleMark('superscript'),
    toggleSubscript: () => editor.commands.toggleMark('subscript'),
    codeLanguage: () => codeLanguageButton.click(),
    insertTable: insertDefaultTable,
    openTikz: () => tikzButton.click(),
  },
  paragraph: {
    toggleIndent: () => setParagraphIndent(editor,!paragraphHasIndent(editor)),
  },
  table: {
    addRow: () => addNativeTableAxis('row')??editor.commands.addRowAfter(),
    addColumn: () => addNativeTableAxis('column')??editor.commands.addColumnAfter(),
    deleteRow: () => editNativeTable('deleteRow')??editor.commands.deleteRow(),
    deleteColumn: () => editNativeTable('deleteColumn')??editor.commands.deleteColumn(),
  },
};
const nativeBindings=compileKeybindings({
  system:{copy:'mod+c',cut:'mod+x',paste:'mod+v',selectAll:'mod+a'},
  source:{find:'mod+f',replace:'mod+h',undo:'mod+z',redo:['mod+y','mod+shift+z'],complete:'ctrl+space',
    indent:'tab',outdent:'shift+tab',zoomIn:['mod+equal','mod+plus'],zoomOut:'mod+minus',zoomReset:'mod+0'},
  math:{undo:['ctrl+z','meta+z'],redo:['ctrl+y','meta+y','ctrl+shift+z','meta+shift+z'],
    palette:'backslash',nextSlot:'tab',previousSlot:'shift+tab'},
},{isMac});
const nativeTypingCommands=new Map([
  ['toggleBold','bold'],['toggleItalic','italic'],['toggleUnderline','underline'],['toggleCode','code'],['toggleStrike','strike'],
  ['toggleSuperscript','superscript'],['toggleSubscript','subscript'],['toggleSmallCaps','smallcaps'],
  ['toggleBox','boxed'],['toggleCircled','circled'],
]);
const nativeTypingMarks=new Set([...nativeTypingCommands.values(),'textStyle']);
const nativeRangeCommands=new Set([...nativeTypingCommands.keys(),'clearFormatting']);
function nextContextMarker($from){
  for(let depth=$from.depth;depth>0;depth--){
    const node=$from.node(depth),type=node.type.name;
    const key={orderedList:'labelStyle',bulletList:'marker',heading:'numbered'}[type];
    if(!key)continue;
    const choices={orderedList:[null,'decimal-parens','lower-alpha','lower-roman'],bulletList:[null,'◦','▪'],heading:[true,false]}[type];
    const value=choices[(choices.indexOf(node.attrs[key])+1)%choices.length];
    return {node,position:$from.before(depth),attrs:{[key]:value}};
  }
  return null;
}
const nativeTextStructures={
  paragraph:['setParagraph'],section:['toggleHeading',{level:1,command:null}],
  subsection:['toggleHeading',{level:2,command:null}],subsubsection:['toggleHeading',{level:3,command:null}],
  toggleBulletList:['toggleBulletList'],toggleOrderedList:['toggleOrderedList'],toggleBlockquote:['toggleBlockquote'],
  alignLeft:['updateAttributes','paragraph',{align:'left'}],
  alignRight:['updateAttributes','paragraph',{align:'right'}],
  alignCenter:['updateAttributes','paragraph',{align:'center'}],
  alignJustify:['updateAttributes','paragraph',{align:'justify'}],
};
function nativeParagraphFormattingActive(){
  return nativeTexPreview?.hasNativeTextFocus?.()||nativeWorkspaceRequested()&&nativeTexPreview?.verifiedTextRange?.();
}
function runNativeTextCommand(command,context,event){
  if(command==='insertTable')return insertNativeTableFromProse();
  if(command==='literalBacktick')return nativeTexPreview.insertLiteralText('`');
  if(command==='hardBreak')return nativeTexPreview.startHardBreak();
  if(command==='leaveEnvironment'||command==='leaveAllEnvironments')
    return nativeTexPreview.leaveTextEnvironment(command==='leaveAllEnvironments');
  if(command==='openTikz'||command==='codeLanguage'){
    shortcutActions.editor[command]();
    return true;
  }
  if(command==='toggleContextMarker'){
    if(!nativeTexPreview.useTextSelection())return false;
    const target=nextContextMarker(editor.state.selection.$from);
    return Boolean(target&&runNativeTextStructure('updateAttributes',target.node.type.name,target.attrs));
  }
  if(Object.hasOwn(nativeTextStructures,command))return runNativeTextStructure(...nativeTextStructures[command]);
  const range=nativeTexPreview.verifiedTextRange?.();
  const caret=range?.[0];
  const unmarked=caret&&caret===range[1]&&nativeTypingCommands.has(command)&&
    !caret.paragraph.heading&&!caret.paragraph.container&&!caret.paragraph.tableCell&&!caret.paragraph.wrapped&&
    caret.paragraph.runs.some(run=>run.from16<=caret.local&&run.to16>=caret.local&&
      !caret.paragraph.parts[run.partIndex]?.marks?.length);
  if(!nativeRangeCommands.has(command)||!nativeTexPreview.useTextSelection(!unmarked))return false;
  if(command==='toggleBox'||command==='toggleCircled')return editor.commands.toggleMark(nativeTypingCommands.get(command));
  return shortcutActions.editor[command](context,event);
}
function withNativeTextCommand(command,legacy){
  return (...args)=>nativeTexPreview?.hasNativeTextFocus?.()?runNativeTextCommand(command):legacy(...args);
}
installKeybindings(window, {
  getBindings: () => config.bindings,
  nativeBindings,
  getContext(event) {
    if(event.target.closest?.('.settings-panel'))return {element:event.target,scopes:[]};
    if(event.target.closest?.('#project-file-view'))return {element:event.target,projectPreview:true,scopes:['global']};
    if(event.target.closest?.('.metadata-editor'))return {element:event.target,scopes:['global']};
    if(event.target.closest?.('.inline-block-source'))return {element:event.target,scopes:[]};
    if(event.target.closest?.('.save-changes-dialog'))return {element:event.target,scopes:[]};
    if(startPage?.open||event.target.closest?.('.module-window'))return {element:event.target,scopes:[]};
    if(nativeTexPreview?.hasMathInput?.(event))
      return {element:event.target,nativeMath:true,scopes:shortcutContexts.nativeMath};
    if(nativeTexPreview?.hasTextInput?.(event))
      return {element:event.target,nativeText:true,
        scopes:nativeTexPreview.inTableCell()?shortcutContexts.nativeTable:shortcutContexts.nativeParagraph};
    if (event.target.closest?.('.tex-code .cm-content'))
      return {element:sourceView.editorView?.contentDOM,source:true,scopes:shortcutContexts.source};
    if (event.target.closest?.('.tex-code'))return {element:event.target,scopes:['global'],only:'save'};
    // Let the pane's local font handler own these keys before the global
    // capture-phase router can turn them into whole-document zoom actions.
    if (event.target.closest?.('.tex-preview') && (event.ctrlKey || event.metaKey) &&
        !event.altKey && ['+', '=', '-', '0'].includes(event.key)) return {element:event.target,scopes:[]};
    const field = event.composedPath().find(node => node?.tagName === 'MATH-FIELD');
    if (field && paper.contains(field)) return { element:field, field, scopes:shortcutContexts.math };
    if (documentFind.panel.contains(event.target)) return { element:documentFind.panel, scopes:['editor'], only:'find' };
    // A dialog or project mutation can leave focus on the body while Source mode
    // is still the visible editing surface. Keep its shortcuts available.
    if (!sourceView.hidden && document.activeElement === document.body)
      return { element:sourceView.editorView?.contentDOM ?? document.body, source:true, scopes:shortcutContexts.source };
    if (!editor.view.hasFocus()) return { element:document.activeElement, scopes:['global'] };
    if (editor.view.composing) return { element:editor.view.dom, scopes:[] };
    editor.view.domObserver.flush();
    const scopes = shortcutContexts.body.filter(scope =>
      scope!=='table'&&scope!=='paragraph' || editor.isActive(scope));
    return { element:editor.view.dom, scopes };
  },
  run({scope,command},context,event) {
    if(context.projectPreview && !['documentMode','sourceMode','splitMode','settings','toggleFiles',
      'searchProject','saveAll','closeProject','refreshProject','showOutline','editProjectIncludes'].includes(command))return false;
    if((context.nativeText||context.nativeMath)&&scope==='editor'&&command==='find'){
      documentFind.show();return true;
    }
    if((context.nativeText||context.nativeMath)&&scope==='editor'&&command==='editMath')
      return nativeTexPreview.editAdjacentFormula();
    if(context.nativeMath&&scope==='editor')return false;
    if(context.nativeText&&scope==='editor'){
      if(command==='leaveFile')return nativeTexPreview.leaveFile();
      if(['insertDisplayMath','insertInlineMath','insertEquation','insertCases'].includes(command))return shortcutActions.editor[command]();
      return runNativeTextCommand(command,context,event);
    }
    if(context.nativeText&&scope==='table'&&!nativeTexPreview.useTextSelection())return false;
    if(context.nativeText&&scope==='paragraph'&&command==='toggleIndent'){
      return nativeTexPreview.useTextSelection()&&updateSelectedParagraphs(
        indentationAttributes(editor.getAttributes('paragraph'),!paragraphHasIndent(editor)));
    }
    if (scope === 'math') {
      if(!context.nativeMath)return runMathShortcut(command,context.field,event);
      if(command==='palette'){showCommands(context.element,'math');return true;}
      return nativeTexPreview.runMathCommand(command)||
        (command==='addRow'&&addNativeTableAxis('row')===true)||(command==='addColumn'&&addNativeTableAxis('column')===true);
    }
    if (scope === 'source') return sourceView.runShortcut(command);
    if (scope === 'system') {
      if(command==='selectAll') {
        if(context.nativeText||context.nativeMath)return nativeTexPreview.selectAll();
        if(context.source)return sourceView.runShortcut('selectAll');
        if(context.field)return context.field.executeCommand('selectAll');
        return editor.commands.selectAll();
      }
      const key={copy:'c',cut:'x',paste:'v'}[command];
      if(!event.altKey&&!event.shiftKey&&event.key.toLowerCase()===key&&
          (isMac?event.metaKey&&!event.ctrlKey:event.ctrlKey&&!event.metaKey))return 'native';
      clipboard[command]().catch(reportClipboardError);
      return true;
    }
    return shortcutActions[scope][command](context,event);
  },
});
// Trackpad pinch arrives as a ctrl+wheel event without a Control key press.
let controlKeyHeld = false;
function trackControlKey(event) { controlKeyHeld = event.ctrlKey; }
window.addEventListener('keydown', trackControlKey, true);
window.addEventListener('keyup', trackControlKey, true);
window.addEventListener('blur', () => { controlKeyHeld = false; });

// Listening on the window keeps document zoom in charge outside the paper.
window.addEventListener('wheel', event => {
  if (event.defaultPrevented || !(event.ctrlKey || event.metaKey && /Mac/.test(navigator.platform)) || !config.value.interface.zoomOnCtrlWheel) return;
  event.preventDefault();
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
  const smallPixelDelta = event.deltaMode === 0 && Math.abs(event.deltaY) < 50;
  const speed = smallPixelDelta ? 0.24 : 0.12;
  const webPinch = smallPixelDelta && !controlKeyHeld && !window.lineaeDesktop;
  setZoom(wheelZoom - event.deltaY * units * speed * (webPinch ? 1.5 : 1));
  clearTimeout(zoomSaveTimer);
  zoomSaveTimer=setTimeout(saveZoom,200);
}, { passive: false });
const environment = document.createElement('span'); environment.className='environment-tag';
function updateEnvironment() {
  const field=document.activeElement?.tagName==='MATH-FIELD' ? document.activeElement : null;
  const native=nativeTexPreview?.focusedCaret?.();
  const name=native?.kind==='math'?(native.formula.kind==='displayMath'?'display math':'inline math'):
    field ? (field.closest('.math-display')?'display math':'inline math') :
    !sourceView.hidden?'LaTeX': ['table','listItem','heading'].find(type=>editor.isActive(type)) ?? 'text';
  const labels={matrix:t('矩阵','Matrix'),'display math':t('行间公式','Display math'),'inline math':t('行内公式','Inline math'),table:t('表格','Table'),listItem:t('列表','List'),heading:t('标题','Heading'),text:t('正文','Text'),LaTeX:t('源码','Source')};
  const nativeLabels={frac:t('分式','Fraction'),sqrt:t('根式','Radical'),numerator:t('分子','Numerator'),
    denominator:t('分母','Denominator'),radicand:t('被开方数','Radicand'),degree:t('根指数','Root degree'),
    superscript:t('上标','Superscript'),subscript:t('下标','Subscript'),integrand:t('被积式','Integrand'),operand:t('运算主体','Operand')};
  const location=({row,column})=>t('第 '+row+' 行，第 '+column+' 列','Row '+row+', column '+column);
  const context=native?.kind==='math'?nativeMathContext(native).map(entry=>entry.text??
    (entry.key==='cell'?location(entry):nativeLabels[entry.key])):
    native?.paragraph?.tableCell?[location({row:native.paragraph.tableCell.row+1,column:native.paragraph.tableCell.column+1})]:
    field?mathEnvironment(field):[];
  environment.textContent=[labels[name],...context].join(' › ');
  environment.dataset.environment=name;
}
statusItems.append(themeButton);
documentStatus.notices.append(saveProgress,document.querySelector('#status'),precisionStatus);
const statusActions=document.createElement('div');statusActions.className='document-status-actions';
statusActions.append(statusItems,paginationButton,modes,zoomControls);
footer.append(documentStatus.metrics,documentStatus.notices,environment,statusActions);
document.body.append(footer);
sourceView.mountStatus(documentStatus);
scale();updatePaginationButton();
const shortcutPriority=installShortcutPriority({getBindings:()=>config.bindings});
function nativeProsePosition(paragraph,from,to){
  if(!sourceView.hidden||!paragraph?.parts)return null;
  const project=projectExplorer?.model,composition=projectDocument.composition;
  const file=project?.files.get(paragraph.filePath);
  if(project&&(file?.draft!==paragraph.source||!composition&&file?.id!==project.activeFileId))return null;
  if(!composition&&source()!==paragraph.source)return null;
  const range=nativeEditorRange({doc:editor.state.doc,projection,composition,file,paragraph,from,to});
  return range?{range,project,composition,file}:null;
}
function refreshNativeTextEnvironment(tr,position,sourceBlock,source,change,documentClass){
  return refreshNativeTextEnvironmentChanges(tr,position,sourceBlock,source,[change],documentClass);
}
function refreshNativeTextEnvironmentChanges(tr,position,sourceBlock,source,changes,documentClass){
  if(!sourceBlock||changes.some(change=>change.from<sourceBlock.from||change.to>sourceBlock.to))return false;
  const raw=changes.reduce((value,change)=>value.slice(0,change.from-sourceBlock.from)+
    change.insert+value.slice(change.to-sourceBlock.from),source.slice(sourceBlock.from,sourceBlock.to));
  // Import with the same capability the block was loaded with: the main
  // document uses its own class; project regions and other classless paths
  // keep the legacy import.
  const [parsed,...rest]=importBlocks(raw,documentClass?{documentClass}:undefined);
  const node=tr.doc.nodeAt(position);
  if(rest.length||parsed?.type!=='blockquote'||node?.type.name!=='blockquote')return false;
  const verified=tr.doc.type.schema.nodeFromJSON(parsed);
  if(verified.attrs.latexEnvironment!==node.attrs.latexEnvironment||!verified.content.eq(node.content))return false;
  if(verified.attrs.environmentSource)tr.setNodeMarkup(position,undefined,verified.attrs);
  return true;
}
function matchesNativeProseBlock(state,tr,source,draft,change,index){
  const owner=projection?.blocks.find(block=>block.index===index&&block.count===1&&
    change.from>=block.from&&change.to<=block.to);
  if(!owner)return false;
  const [updated,...rest]=importBlocks(draft.slice(owner.from,owner.to+draft.length-source.length));
  return !rest.length&&updated?.type==='paragraph'&&state.schema.nodeFromJSON(updated).eq(tr.doc.child(index));
}
function dispatchVerifiedNativeProse(state,tr,source,draft,change,index){
  if(!matchesNativeProseBlock(state,tr,source,draft,change,index))return false;
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  return Boolean(projected&&dispatchNativeParagraphChange(state,tr,source,draft,change,projected));
}
function startFootnote(native){
  const {doc,selection}=editor.state;
  return editPageFootnote({editor,page:documentPage,native,commit:value=>{
    if(editor.state.doc!==doc)return false;
    const text=footnoteParts(value).map(part=>part.source ??
      serialize({type:'text',text:part.text.replaceAll('\\$','$')})).join('');
    const attrs={text};
    if(native){
      insertNativeInlineNode('footnote',attrs);
      return editor.state.doc!==doc;
    }
    const tr=closeHistory(editor.state.tr).setSelection(selection)
      .replaceSelectionWith(editor.schema.nodes.footnote.create(attrs),false);
    editor.view.dispatch(tr);
    return editor.state.doc!==doc;
  }});
}
async function nativeInlineCommand(type,equation=false){
  const original=editor.state.doc;
  const value=await askText(type==='cite'?t('文献键','Citation key'):t('引用标签','Reference label'));
  if(!value||editor.state.doc!==original||!equationLabelKey.test(value))return false;
  return insertNativeInlineNode(type,{key:value,...(equation&&{equation:true,command:'eqref'})});
}
function insertNativeInlineNode(type,attrs){
  const stops=nativeTexPreview.verifiedTextRange();
  if(!stops)return false;
  const [first,last]=stops,{paragraph}=first;
  if(paragraph.heading||paragraph.tableCell||paragraph.container||paragraph.wrapped)return false;
  const target=nativeProsePosition(paragraph,first.local,last.local);
  if(!target||target.range.marks?.length||target.range.endpoints.start!==target.range.endpoints.end)return false;
  const started=performance.now(),{state}=editor;
  const symbol=type==='textCommand';
  const latex=serialize(symbol?state.schema.text(textCommands[attrs.name],[state.schema.marks.textCommand.create(attrs)]).toJSON()
    :state.schema.nodes[type].create(attrs).toJSON());
  const [parsed]=importBlocks(latex),item=parsed?.content?.[0];
  if(parsed?.type!=='paragraph'||parsed.content.length!==1||item?.type!==(symbol?'text':type))return false;
  const node=state.schema.nodeFromJSON(item),{range,composition,project,file}=target;
  const tr=state.tr.replaceWith(range.from,range.to,node);
  tr.setSelection(TextSelection.create(tr.doc,range.from+node.nodeSize));
  const {source,filePath:path}=paragraph;
  const {docOffset:from}=first,{docOffset:to}=last;
  const change={from,to,insert:latex};
  let draft=source.slice(0,from)+latex+source.slice(to),offset=from+latex.length;
  const rootId=composition?.rootId,root=rootId&&rootId!==file.id?project.file(rootId).draft:source;
  const dependency=nativePackagePatch(root,latex);
  if(dependency===false)return false;
  let applied;
  if(composition){
    const drafts=new Map([[file.id,draft]]);
    if(dependency){
      const before=drafts.get(rootId)??root;
      const updated=before.slice(0,dependency.from)+dependency.insert+before.slice(dependency.to);
      drafts.set(rootId,updated);
      if(rootId===file.id){draft=updated;offset+=dependency.delta;}
    }
    applied=dispatchNativeProjectChange(state,tr,project,drafts);
  }else if(dependency){
    if(!matchesNativeProseBlock(state,tr,source,draft,change,range.match.index))return false;
    draft=draft.slice(0,dependency.from)+dependency.insert+draft.slice(dependency.to);
    offset+=dependency.delta;
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    applied=Boolean(projected&&dispatchNativeParagraphChange(state,tr,source,draft,textPatch(source,draft)[0],projected));
  }else applied=dispatchVerifiedNativeProse(state,tr,source,draft,change,range.match.index);
  if(!applied)return false;
  editor.view.dispatch(closeHistory(editor.state.tr));
  nativeTexPreview.refocusTextInput();
  return nativeTexPreview.preserveSourceCaret({source:draft,offset,path},started,'text');
}
function commitNativeContainerDraft(state,tr,target,paragraph,change,offset){
  const {source,filePath:path}=paragraph;
  const {range,composition,project,file}=target;
  const draft=source.slice(0,change.from)+change.insert+source.slice(change.to);
  const result={source:draft,offset,path};
  const columns=paragraph.container?.type==='multiColumn';
  if(composition&&!columns)return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]))?result:null;
  const block=range.match.sourceBlock;
  if(!block||change.from<block.from||change.to>block.to)return null;
  const raw=draft.slice(block.from,block.to+draft.length-source.length);
  const parsed=parseDocument(raw,{fragment:true})?.blocks.flatMap(importBlocks);
  if(parsed?.length!==1)return null;
  const verified=state.schema.nodeFromJSON(parsed[0]);
  if(columns){
    const resolved=state.doc.resolve(range.from);
    let depth=resolved.depth;
    while(depth>0&&resolved.node(depth).type.name!=='multiColumn')depth--;
    if(!depth||verified.type.name!=='multiColumn')return null;
    const position=tr.mapping.map(resolved.before(depth),-1);
    if(tr.doc.nodeAt(position)?.type!==verified.type)return null;
    tr.setNodeAttribute(position,'multicolumnSource',verified.attrs.multicolumnSource);
    // Only the carrier can come from reparsing. The transaction must still
    // produce exactly the verified contents and column attributes.
    if(!verified.eq(tr.doc.nodeAt(position)))return null;
  }else if(!verified.eq(tr.doc.child(range.match.index)))return null;
  if(composition)return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]))?result:null;
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  return projected&&dispatchNativeParagraphChange(state,tr,source,draft,change,projected)?result:null;
}
function isNativeListParagraph(paragraph){
  return ['bulletList','orderedList'].includes(paragraph.container?.type)&&paragraph.parts.length===1&&
    !paragraph.parts[0].marks?.length&&!paragraph.wrapped;
}
function splitNativeListItem(state,target,paragraph,from,to,text){
  const {range}=target,{source}=paragraph;
  const position=state.doc.resolve(range.from);
  if(position.depth<2||position.index(position.depth-1)!==0||
    position.node(position.depth-1).type.name!=='listItem')return null;
  const {listItem,paragraph:paragraphType}=state.schema.nodes;
  const types=[{type:listItem},{type:paragraphType}];
  const tr=state.tr.delete(range.from,range.to);
  if(!canSplit(tr.doc,range.from,2,types))return null;
  const eol=source.includes('\r\n')?'\r\n':'\n';
  const before=source.slice(0,paragraph.from16).split(/\r?\n/).at(-1);
  const indent=/^([ \t]*)\\item\b/.exec(before)?.[1]??'';
  const insert=eol+indent+'\\item '+serialize({type:'text',text});
  const change={from:paragraph.from16+from,to:paragraph.from16+to,insert};
  tr.split(range.from,2,types);
  const next=range.from+4;
  if(text)tr.insertText(text,next);
  tr.setSelection(TextSelection.create(tr.doc,next+text.length));
  return commitNativeContainerDraft(state,tr,target,paragraph,change,change.from+insert.length);
}
function joinNativeListItems(first,last,from,to){
  if(first.local!==first.paragraph.text.length||last.local!==0||
    !/^\s*\\item[\t \r\n]+$/.test(first.paragraph.source.slice(from,to)))return null;
  const left=nativeProsePosition(first.paragraph,first.local,first.local);
  const right=nativeProsePosition(last.paragraph,last.local,last.local);
  if(!left||!right||left.range.match.sourceBlock?.from!==right.range.match.sourceBlock?.from)return null;
  const {state}=editor;
  const $left=state.doc.resolve(left.range.from),$right=state.doc.resolve(right.range.from),item=$left.depth-1;
  if(item<1||$left.depth!==$right.depth||$left.node(item).type.name!=='listItem'||
     $right.node(item).type.name!=='listItem'||$left.node(item).childCount!==1||
     $right.node(item).childCount!==1||$left.after(item)!==$right.before(item))return null;
  const tr=state.tr.join($left.after(item),2);
  tr.setSelection(TextSelection.create(tr.doc,left.range.from));
  return commitNativeContainerDraft(state,tr,left,first.paragraph,{from,to,insert:''},from);
}
function applyTextStyle(attributes){
  if(!nativeParagraphFormattingActive()){
    const current=editor.getAttributes('textStyle');
    const next={...current,...attributes};
    const kept=['color','colorName','backgroundColor','backgroundColorName',
      'backgroundColorCommand','backgroundColorDefinedName','fontFamily','fontSize']
      .some(key=>next[key]!==null&&next[key]!==undefined&&next[key]!=='');
    const chain=editor.chain().focus();
    return (kept?chain.setMark('textStyle',attributes):chain.unsetMark('textStyle')).run();
  }
  const stops=nativeTexPreview.verifiedTextRange();
  if(!stops||!nativeTexPreview.useTextSelection())return false;
  const [first,last]=stops,{paragraph}=first,{state}=editor;
  if(paragraph.container||paragraph.heading||paragraph.wrapped||paragraph.tableCell)return false;
  const target=nativeProsePosition(paragraph,first.local,last.local);
  if(!target||target.range.endpoints.start!==target.range.endpoints.end)return false;
  const type=state.schema.marks.textStyle,stored=state.storedMarks??[];
  const baseline=target.range.marks??[];
  const previous=first===last?stored.find(mark=>mark.type===type)?.attrs:null;
  const command=attributes.backgroundColorCommand??previous?.backgroundColorCommand;
  const soul=command==='soul'||command==='soul-bare';
  // The native source-range verifier recognizes HTML color groups for generated text marks.
  const style=type.create({...previous,...attributes,colorName:null,
    ...(soul?{}:{backgroundColorName:null,backgroundColorDefinedName:null})});
  const [sample]=importBlocks(serialize(state.schema.text('x',[style]).toJSON()));
  const canonical=sample?.content?.[0]?.marks?.find(mark=>mark.type==='textStyle');
  if(first===last){
    if(baseline.length)return false;
    const marks=stored.filter(mark=>mark.type!==type);
    if(canonical)marks.push(state.schema.markFromJSON(canonical));
    editor.view.dispatch(state.tr.setStoredMarks(marks));
    nativeTexPreview.refocusTextInput();
    return true;
  }
  if(!canonical)return false;
  const started=performance.now(),{from,to}=target.range;
  const insert=state.doc.textBetween(from,to),latex=paragraph.text.slice(first.local,last.local);
  const marks=baseline.filter(mark=>mark.type!==type);
  marks.push(type.create({...baseline.find(mark=>mark.type===type)?.attrs,...canonical.attrs}));
  const wrapper=state.schema.markFromJSON(canonical);
  const serialized=serialize(state.schema.text(insert,[wrapper]).toJSON());
  const committed=commitNativeMarkedText(paragraph,{from:first.local,to:last.local,insert,latex},target,marks,serialized);
  if(!committed)return false;
  nativeTexPreview.refocusTextInput();
  return nativeTexPreview.preserveSourceCaret(committed,started,'text');
}
async function editNativeDescription(existing){
  if(existing&&!editor.isActive('descriptionItem'))return false;
  const document=editor.state.doc;
  const raw=existing?editor.getAttributes('descriptionItem').term:'';
  const current=decodeProse(raw)?.text??raw;
  const term=await askText(t('术语','Term'),current);
  if(term===null||existing&&term===current||/[\[\]\r\n]/.test(term)||editor.state.doc!==document)return false;
  return runNativeTextStructure(existing?'updateAttributes':'wrapIn','descriptionItem',
    {term:serialize({type:'text',text:term})});
}
function commitNativeMarkedText(paragraph,patch,target,marks,serialized){
  const {state}=editor,{range,composition,project,file}=target;
  const node=editor.schema.text(patch.insert,marks),insert=serialized??serialize(node.toJSON());
  const raw=patch.latex??patch.insert,inside=insert.lastIndexOf(raw);
  if(inside<0||insert===raw)return null;
  const {source,filePath:path}=paragraph,from=paragraph.from16+patch.from,to=paragraph.from16+patch.to;
  const change={from,to,insert};
  let draft=source.slice(0,from)+insert+source.slice(to),offset=from+inside+raw.length;
  const tr=state.tr.replaceWith(range.from,range.to,node);
  tr.setSelection(TextSelection.create(tr.doc,range.from+node.nodeSize)).setStoredMarks(marks);
  const fragment=projectFileKind==='tex';
  const candidate=projectMixedDocument(draft,{filePath:path,fragment,splitIncludes:Boolean(composition)})?.paragraphs.find(next=>
    next.from16<=offset&&next.runs.some(run=>next.from16+run.from16<=offset&&next.from16+run.to16>=offset));
  if(!candidate)return null;
  const rootId=composition?.rootId;
  const root=rootId&&rootId!==file.id?project.file(rootId).draft:source;
  const dependency=nativePackagePatch(root,insert);
  if(dependency===false)return null;
  if(composition){
    const drafts=new Map([[file.id,draft]]);
    if(dependency){
      const before=rootId===file.id?draft:root;
      const rootDraft=before.slice(0,dependency.from)+dependency.insert+before.slice(dependency.to);
      drafts.set(rootId,rootDraft);
      if(rootId===file.id){draft=rootDraft;offset+=dependency.delta;}
    }
    return dispatchNativeProjectChange(state,tr,project,drafts)?{source:draft,offset,path}:null;
  }
  if(!dependency)return dispatchVerifiedNativeProse(state,tr,source,draft,change,range.match.index)?{source:draft,offset,path}:null;
  if(!matchesNativeProseBlock(state,tr,source,draft,change,range.match.index))return null;
  draft=draft.slice(0,dependency.from)+dependency.insert+draft.slice(dependency.to);
  offset+=dependency.delta;
  const [combined]=textPatch(source,draft);
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment});
  return projected&&dispatchNativeParagraphChange(state,tr,source,draft,combined,projected)?{source:draft,offset,path}:null;
}
function runNativeTextStructure(command,...args){
  const started=performance.now();
  const verified=nativeTexPreview.verifiedTextRange?.();
  if(!verified||!nativeTexPreview.useTextSelection())return false;
  const [first,last]=verified,{paragraph}=first;
  if(paragraph.tableCell||paragraph.container&&!['bulletList','orderedList','descriptionList','blockquote'].includes(paragraph.container.type))return false;
  const target=nativeProsePosition(paragraph,first.local,last.local);
  if(!target)return false;
  const {state}=editor,tr=state.tr;
  const chain=new CommandManager({editor}).createChain(tr);
  if(!chain[command](...args).run()||!tr.docChanged)return false;
  const {source,filePath}=paragraph,{composition,project,file}=target;
  const fragment=projectFileKind==='tex';
  const rootId=composition?.rootId;
  const root=rootId&&rootId!==file.id?project.file(rootId).draft:source;
  const attributes=command==='updateAttributes'&&args[0]==='paragraph'&&args[1];
  const theorem=command==='wrapIn'&&args[0]==='theoremBlock'&&args[1]?.kind;
  const listStyle=command==='updateAttributes'&&
    (args[0]==='orderedList'&&args[1].labelStyle?'enumerate':args[0]==='bulletList'&&args[1].marker?'itemize':null);
  const packageBody=(attributes?.align==='justify'?'\\justifying ':'')+(attributes?.shading?'\\colorbox':'')+
    (theorem?'\\begin{'+theorem+'}':'')+(command==='wrapIn'&&args[0]==='multiColumn'?'\\begin{multicols}':'')+
    (listStyle?'\\begin{'+listStyle+'}[':'');
  const dependency=packageBody?nativePackagePatch(root,packageBody):null;
  if(dependency===false)return false;
  let draft,from,to,shift=0;
  if(composition){
    const updates=projectDocument.changes(tr.doc.toJSON());
    draft=updates?.get(file.id);
    if(!draft||draft===source)return false;
    for(const [id,value] of updates)if(id!==file.id&&value!==project.file(id).draft)return false;
    ({from,to}=textPatch(source,draft)[0]);
    if(dependency){
      const amended=rootId===file.id?draft:root;
      const rootDraft=amended.slice(0,dependency.from)+dependency.insert+amended.slice(dependency.to);
      const drafts=new Map([[file.id,draft],[rootId,rootDraft]]);
      if(!dispatchNativeProjectChange(state,tr,project,drafts))return false;
      if(rootId===file.id){draft=rootDraft;shift=dependency.delta;}
    }else editor.view.dispatch(closeHistory(tr));
    if(editor.state.doc===state.doc)return false;
  }else {
    const owner=projection?.blocks.find(block=>block.from<=paragraph.from16&&
      block.to>=paragraph.from16+paragraph.text.length);
    const changes=richSourceChanges(projection,tr.doc.toJSON());
    if(!owner||!changes?.length||changes.some(change=>change.from<owner.from||change.to>owner.to))return false;
    // A heading wrapper edits both boundaries while preserving the original title.
    draft=changes.reduceRight((value,change)=>value.slice(0,change.from)+change.insert+value.slice(change.to),source);
    let [change]=textPatch(source,draft);
    if(!change)return false;
    ({from,to}=change);
    if(dependency){
      shift=dependency.delta;
      draft=draft.slice(0,dependency.from)+dependency.insert+draft.slice(dependency.to);
      change={from:dependency.from,to,insert:dependency.insert+source.slice(dependency.to,from)+change.insert};
    }
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment});
    if(!projected||!dispatchNativeParagraphChange(state,tr,source,draft,change,projected))return false;
  }
  const changeEnd=to+draft.length-source.length;
  const projectedText=projectMixedDocument(draft,{fragment,filePath,splitIncludes:Boolean(composition)});
  const candidates=projectedText?.paragraphs.filter(next=>next.text===paragraph.text&&
    next.from16<=changeEnd&&next.from16+next.text.length>=from+shift)??[];
  if(candidates.length===1){
    nativeTexPreview.preserveSourceCaret({source:draft,path:filePath,offset:candidates[0].from16+last.local},started,'text');
    nativeTexPreview.focusInput();
  }
  return true;
}
function nativeFormulaPosition(formula){
  if(!sourceView.hidden)return null;
  const project=projectExplorer?.model,composition=projectDocument.composition;
  const file=project?.files.get(formula.filePath);
  if(project&&(file?.draft!==formula.source||!composition&&file?.id!==project.activeFileId))return null;
  if(!composition&&source()!==formula.source)return null;
  const type=formula.kind==='displayMath'?'mathBlock':'math',positions=[];
  editor.state.doc.descendants((node,position)=>{
    if(node.type.name!==type)return;
    if(composition){
      const at=editor.state.doc.resolve(position);
      let region;
      for(let depth=at.depth;depth>0;depth--){
        if(at.node(depth).type.name==='projectRegion'){region=at.node(depth);break;}
      }
      if(region?.attrs.path!==file.path)return;
    }
    positions.push(position);
  });
  if(positions.length!==formula.count)return null;
  const position=positions[formula.ordinal];
  return Number.isInteger(position)?{position,node:editor.state.doc.nodeAt(position),type,project,composition,file}:null;
}
function addNativeTableAxis(axis){
  return editNativeTable(axis==='row'?'insertRow':'insertColumn');
}
function nativePackagePatch(root,body,preambleLines=[]){
  const {start,eol}=parseDocument(root,{fragment:true});
  const packages=resolvePackages(preambleLines.length ? start+eol+preambleLines.join(eol) : start,body);
  const early=packages.filter(rule=>rule.beforeClass).map(({name})=>'\\RequirePackage{'+name+'}');
  const required=[...packages.filter(rule=>!rule.beforeClass).map(({name})=>'\\usepackage{'+name+'}'),
    ...resolveTheoremDeclarations(start,body),...preambleLines.map(line=>line.replace(/\r?\n/g,eol))];
  if(!early.length&&!required.length)return null;
  let next=start;
  if(early.length){
    const classStart=next.search(/^[ \t]*\\documentclass\b/m);
    if(classStart<0)return false;
    next=next.slice(0,classStart)+early.join(eol)+eol+next.slice(classStart);
  }
  const soulLoad=/(^|\r?\n)([ \t]*\\usepackage\s*(?:\[[^\]\r\n]*\])?\s*\{[^{}\r\n]*\bsoul\b[^{}\r\n]*\}[^\r\n]*)/;
  const xcolor='\\usepackage{xcolor}';
  if(required.includes(xcolor)&&soulLoad.test(next)){
    next=next.replace(soulLoad,(_,lead,declaration)=>lead+xcolor+eol+declaration);
    required.splice(required.indexOf(xcolor),1);
  }
  if(required.length){
    const begin=next.lastIndexOf('\\begin{document}');
    if(begin<0)return false;
    next=next.slice(0,begin)+required.join(eol)+eol+next.slice(begin);
  }
  if(next===start)return null;
  const [patch]=textPatch(start,next);
  return {...patch,delta:next.length-start.length};
}
function editNativeTable(operation,style){
  const started=performance.now();
  const caret=nativeTexPreview?.verifiedCaret?.(Boolean(style&&nativeWorkspaceRequested()));
  if(!caret&&nativeTexPreview?.focusedCaret?.())return false;
  const owner=caret?.kind==='text'?caret.paragraph:caret?.formula;
  const cell=owner?.tableCell;
  if(!cell)return caret?false:undefined;
  const target=caret.kind==='text'?nativeProsePosition(owner,caret.local,caret.local):nativeFormulaPosition(owner);
  if(!target)return false;
  const {state}=editor,{project,composition,file}=target;
  const position=target.range?.from??target.position;
  const at=state.doc.resolve(position);
  let depth=at.depth;
  while(depth>0&&at.node(depth).type.name!=='table')depth--;
  if(!depth)return false;
  const node=at.node(depth);
  if(at.depth!==depth+3)return false;
  const start=cell.from16;
  const rawTable=owner.source.slice(start,cell.to16);
  const structured=node.attrs.tabularx||node.attrs.tblr;
  const original=structured?serialize(node.toJSON()):rawTable;
  const decode=source=>{
    const [table,...rest]=importBlocks(source);
    return table?.type==='table'&&!rest.length&&Boolean(table.attrs.tabularx)===Boolean(node.attrs.tabularx)&&
      Boolean(table.attrs.tblr)===Boolean(node.attrs.tblr)
      ?state.schema.nodeFromJSON(table):null;
  };
  if(structured?(original.trimEnd()!==rawTable||!owner.source.startsWith(original,start)):!decode(original)?.eq(node))return false;
  const tableFrom=at.before(depth);
  if(operation==='deleteTable'){
    const tr=state.tr.delete(tableFrom,tableFrom+node.nodeSize);
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tableFrom,tr.doc.content.size))));
    const change={from:start,to:cell.to16,insert:''};
    const draft=owner.source.slice(0,change.from)+owner.source.slice(change.to);
    if(composition)return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]));
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    return Boolean(projected&&dispatchNativeParagraphChange(state,tr,owner.source,draft,change,projected));
  }
  const deleting=operation.startsWith('delete');
  const mergeRange=operation==='mergeCells'?nativeTexPreview.verifiedTableRange():null;
  if(operation==='mergeCells'&&!mergeRange)return false;
  const mergeStart=mergeRange?.[0].paragraph.tableCell,mergeEnd=mergeRange?.[1].paragraph.tableCell;
  const mergeColumn=mergeStart?.column;
  const verticalMerge=mergeStart&&mergeStart.row!==mergeEnd.row;
  const offsetInTable=caret.docOffset-start;
  const wrappers=structured?null:tableStyleParts(original);
  const append=operation==='appendRow';
  // An unobservable cell can also stop native navigation. Only extend a
  // verified grid when this is the actual last cell in the document model.
  if(append&&(!wrappers||!isEditorDefaultTable(node.attrs)||
    cell.row!==node.childCount-1||cell.column!==node.lastChild.childCount-1))return false;
  const body=wrappers?.body??original,bodyFrom=wrappers?.from??0;
  const caretInBody=offsetInTable-bodyFrom;
  const tabularrayCommands={
    insertRow:()=>editTblrRow(original,cell.row,false,offsetInTable),
    insertColumn:()=>editTblrColumn(original,cell.row,cell.column,offsetInTable),
    deleteRow:()=>editTblrRow(original,cell.row,true),
    deleteColumn:()=>editTblrColumn(original,cell.row,cell.column,offsetInTable,true),
    splitCell:()=>splitTblrCell(original,cell.row,cell.column,offsetInTable),
    mergeCells:()=>verticalMerge?mergeTblrRows(original,mergeStart.row,mergeEnd.row,mergeColumn):
      mergeTblrCells(original,cell.row,mergeColumn,mergeEnd.column),
  };
  const columnTableCommands={
    insertRow:()=>insertTableSourceRow(body,cell.row,caretInBody),
    insertColumn:()=>insertTableSourceColumn(body,cell.row,cell.column,caretInBody,isDefaultGrid(node.attrs)),
    deleteRow:()=>removeTableSourceRow(body,cell.row),
    deleteColumn:()=>removeTableSourceColumn(body,cell.row,cell.column,isDefaultGrid(node.attrs)),
    splitCell:()=>splitTableSourceCell(body,cell.row,cell.column,caretInBody)??
      splitTableSourceRowspan(body,cell.row,cell.column,caretInBody),
    mergeCells:()=>verticalMerge?mergeTableSourceRows(body,mergeStart.row,mergeEnd.row,mergeColumn):
      mergeTableSourceCells(body,cell.row,mergeColumn,mergeEnd.column),
  };
  let patch;
  if(style){
    const [key,value]=Object.entries(style)[0];
    if(node.attrs[key]===value)return false;
    const revised=writeTableStyle(original,key,value,owner.source.includes('\r\n')?'\r\n':'\n');
    const before=tableCellRanges(original)?.find(entry=>entry.row===cell.row&&entry.column===cell.column);
    const after=revised&&tableCellRanges(revised)?.find(entry=>entry.row===cell.row&&entry.column===cell.column);
    const [change]=revised?textPatch(original,revised):[];
    if(!change||!before||!after)return false;
    patch={...change,offset:after.offset+offsetInTable-before.offset};
  }else{
    patch=(node.attrs.tblr?tabularrayCommands:columnTableCommands)[append?'insertRow':operation]();
    if(patch&&bodyFrom)patch={...patch,from:patch.from+bodyFrom,to:patch.to+bodyFrom,
      ...(patch.offset!==undefined&&{offset:patch.offset+bodyFrom})};
  }
  if(!patch)return false;
  const raw=original.slice(0,patch.from)+patch.insert+original.slice(patch.to);
  const replacement=decode(raw);
  if(!replacement||style&&!replacement.eq(node.type.create({...node.attrs,...style},node.content)))return false;
  const tr=state.tr.replaceWith(tableFrom,tableFrom+node.nodeSize,replacement);
  const rowIndex=append?cell.row+1:Math.min(mergeStart?.row??cell.row,replacement.childCount-1);
  if(append){
    const first=tableCellRanges(raw)?.find(entry=>entry.row===rowIndex&&entry.column===0);
    if(!first||first.text||!isEditorDefaultTable(replacement.attrs))return false;
    patch.offset=first.offset;
  }
  const row=replacement.child(rowIndex);
  const columnIndex=append?0:Math.min(mergeColumn??cell.column,row.childCount-1);
  let next=tableFrom+4+(mergeRange?row.child(columnIndex).firstChild.content.size:deleting||append?0:position-at.start(depth+3));
  replacement.forEach((before,_position,index)=>{if(index<rowIndex)next+=before.nodeSize;});
  row.forEach((before,_position,index)=>{if(index<columnIndex)next+=before.nodeSize;});
  tr.setSelection(TextSelection.create(tr.doc,next));
  let change={from:start+patch.from,to:start+patch.to,insert:patch.insert};
  let draft=owner.source.slice(0,change.from)+change.insert+owner.source.slice(change.to);
  let offset=patch.offset===undefined?caret.docOffset:start+patch.offset;
  const rootId=composition?.rootId;
  const root=rootId&&rootId!==file.id?project.file(rootId).draft:owner.source;
  const requiresMultirow=verticalMerge&&!node.attrs.tblr;
  const feature=requiresMultirow?'\\multirow':style?.fontSize?.endsWith('pt')?'\\fontsize{10pt}{12pt}\\selectfont':
    style?.tableScale&&style.tableScale!==1?'\\scalebox':null;
  const dependency=feature&&nativePackagePatch(root,feature);
  if(dependency===false)return false;
  if(dependency&&(!rootId||rootId===file.id)){
    const {from,to,insert,delta}=dependency;
    draft=draft.slice(0,from)+insert+draft.slice(to);
    offset+=delta;
    change={from,to:change.to,insert:insert+owner.source.slice(to,change.from)+change.insert};
  }
  const restoreCaret=()=>{
    editor.view.dispatch(closeHistory(editor.state.tr));
    if(style)nativeTexPreview.refocusTextInput();
    if(!deleting)return nativeTexPreview.preserveSourceCaret({source:draft,offset,path:owner.filePath},started,caret.kind);
    const model=projectMixedDocument(draft,{fragment:projectFileKind==='tex',filePath:owner.filePath});
    const target=model?.paragraphs.find(({tableCell})=>tableCell?.from16===start&&tableCell.row===rowIndex&&tableCell.column===columnIndex);
    if(target?.glyphs.length)nativeTexPreview.preserveSourceCaret({source:draft,
      offset:target.from16+target.glyphs[0].from16,path:owner.filePath},started,'text');
    return true;
  };
  if(composition){
    if(dependency){
      const drafts=new Map([[file.id,draft]]);
      if(rootId!==file.id){
        const {from,to,insert}=dependency;
        drafts.set(rootId,root.slice(0,from)+insert+root.slice(to));
      }
      return dispatchNativeProjectChange(state,tr,project,drafts)&&restoreCaret();
    }
    const updates=projectDocument.changes(tr.doc.toJSON());
    if(updates?.get(file.id)!==draft)
      return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]))&&restoreCaret();
    for(const [id,value] of updates)if(id!==file.id&&value!==project.file(id).draft)return false;
    editor.view.dispatch(closeHistory(tr));
    return editor.state.doc!==state.doc&&restoreCaret();
  }
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  return Boolean(projected&&dispatchNativeParagraphChange(state,tr,owner.source,draft,change,projected)&&restoreCaret());
}
function currentNativeProjectComposition(){
  const active=projectDocument.composition,project=projectExplorer?.model;
  if(!active||!project)return null;
  const composition=projectDocument.compose(project,active.rootId,{boundariesOnly:true,repeated:active.repeated,engine:active.engine});
  return composition.issues.length?null:composition;
}
function nativeSelectionComposition(canonical){
  const project=projectExplorer?.model;
  if(!canonical?.hasRepeated||canonical.repeated!=='first'||!project)return canonical;
  const expanded=projectDocument.compose(project,canonical.rootId,{boundariesOnly:true,repeated:'all',engine:canonical.engine});
  return expanded.issues.length?canonical:expanded;
}
function emptyContinuation(region,composition,doc){
  const index=Number(region.key);
  const latest=composition?.regions[index];
  const node=Number.isInteger(index)&&index>=0&&index<doc.childCount?doc.child(index):null;
  if(!latest||latest.path!==region.path||latest.from!==region.from||latest.to!==region.to||
    node?.type.name!=='projectRegion'||node.attrs.regionKey!==region.key||node.attrs.path!==region.path||
    node.childCount!==1||node.firstChild.type.name!=='paragraph'||node.firstChild.content.size)return null;
  const source=composition.sources.get(region.id);
  if(source===undefined||source.slice(region.from,region.to).trim())return null;
  let start=1;
  for(let i=0;i<index;i++)start+=doc.child(i).nodeSize;
  return {source,start:start+1};
}
const nativeTextContainers=new Set(['blockquote','theoremBlock','orderedList','bulletList','descriptionList','multiColumn','table']);
function nativeTextEnvironment(caret,outermost){
  if(caret?.kind!=='text')return null;
  const {paragraph}=caret,{source,filePath:path,occurrence=0}=paragraph;
  const target=nativeProsePosition(paragraph,caret.local,caret.local);
  if(!target)return null;
  const {state}=editor,{range,composition,file}=target;
  const $from=state.doc.resolve(range.from),depth=composition?2:1;
  if($from.depth<=depth||!nativeTextContainers.has($from.node(depth).type.name))return null;
  if(!outermost){
    for(let level=depth+1;level<$from.depth;level++)if(nativeTextContainers.has($from.node(level).type.name))return null;
  }
  const owner=range.match.sourceBlock??(paragraph.tableCell&&{from:paragraph.tableCell.from16,to:paragraph.tableCell.to16});
  if(!owner)return null;
  const region=composition?.regions[$from.index(0)];
  if(composition&&(!region||region.id!==file.id||owner.to>region.to))return null;
  const document=parseDocument(source,{fragment:projectFileKind==='tex'});
  if(!document)return null;
  const limit=region?.to??source.length-document.end.length;
  return {path,source,occurrence,from:owner.to,to:limit,owner,after:$from.after(depth),eol:document.eol};
}
function continueNativeTextEnvironment(caret,outermost,text){
  const end=nativeTextEnvironment(caret,outermost);
  if(!end||!text.trim()||/[\r\n]/.test(text))return null;
  const {source,path,after,owner,eol,to}=end;
  if(source.slice(owner.to,to).trim())return null;
  const tail=source.slice(owner.from,owner.to);
  const from=owner.from+tail.trimEnd().length;
  const line=eol+eol+serialize({type:'text',text});
  const insert=line+(from===to&&to<source.length?eol:'');
  const draft=source.slice(0,from)+insert+source.slice(from);
  const {state}=editor,{schema}=state;
  const paragraph=schema.nodes.paragraph.create(null,schema.text(text));
  const tr=state.tr.insert(after,paragraph);
  tr.setSelection(TextSelection.create(tr.doc,after+text.length+1));
  const composition=projectDocument.composition,project=projectExplorer?.model;
  if(composition){
    const file=project?.files.get(path);
    if(!file||!dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]])))return null;
  }else{
    const revised=parseDocument(draft.slice(owner.from,to+insert.length),{fragment:true})?.blocks.flatMap(importBlocks);
    if(revised?.length!==2||!schema.nodeFromJSON(revised[0]).eq(state.doc.resolve(after).nodeBefore)||
      !schema.nodeFromJSON(revised[1]).eq(paragraph))return null;
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    if(!projected||!dispatchNativeParagraphChange(state,tr,source,draft,{from,to:from,insert},projected))return null;
  }
  return {source:draft,offset:from+line.length,path};
}
function nativeWholeTablePosition(table){
  const {owner,from16,to16}=table;
  const target=owner.parts?nativeProsePosition(owner,owner.runs[0]?.from16,owner.runs[0]?.from16):
    nativeFormulaPosition(owner);
  if(!target)return null;
  const {state}=editor;
  const current=state.doc.resolve(target.range?.from??target.position);
  let depth=current.depth;
  while(depth>0&&current.node(depth).type.name!=='table')depth--;
  if(depth!==(target.composition?2:1))return null;
  const node=current.node(depth),position=current.before(depth);
  const raw=owner.source.slice(from16,to16);
  const [parsed,...rest]=importBlocks(raw);
  if(parsed?.type!=='table'||rest.length||!state.schema.nodeFromJSON(parsed).eq(node))return null;
  return {...target,node,position};
}
function editNativeMixedSelection(spans,insert){
  if(spans.length<2||/[\r\n]/.test(insert)||!spans.some(span=>span.formula||span.table))return null;
  const {state}=editor;
  const items=spans.map(({formula,paragraph,table,from,to})=>{
    if(table){
      const target=nativeWholeTablePosition(table);
      const {owner,from16,to16}=table;
      return target?{...target,path:owner.filePath,source:owner.source,occurrence:owner.occurrence,
        left:from16,right:to16,begin:from16,end:to16}:null;
    }
    if(formula){
      const target=nativeFormulaPosition(formula);
      if(target?.type!=='mathBlock')return null;
      const [parsed,...rest]=importBlocks(formula.source.slice(formula.outerFrom16,formula.outerTo16));
      if(!parsed||rest.length||!state.schema.nodeFromJSON(parsed).eq(target.node))return null;
      return {...target,path:formula.filePath,source:formula.source,occurrence:formula.occurrence,
        left:formula.outerFrom16,right:formula.outerTo16,begin:formula.outerFrom16,end:formula.outerTo16};
    }
    if(!paragraph||paragraph.heading||paragraph.container||paragraph.tableCell||paragraph.wrapped||
      paragraph.parts.some(part=>part.kind!=='text'||part.marks?.length))return null;
    const target=nativeProsePosition(paragraph,from,to);
    if(!target||target.range.match.node.type.name!=='paragraph'||target.range.match.node.attrs.explicitIndent||
      target.range.match.node.attrs.indent===false)return null;
    return {...target,node:target.range.match.node,position:target.range.match.offset,path:paragraph.filePath,
      source:paragraph.source,occurrence:paragraph.occurrence,left:paragraph.from16+from,right:paragraph.from16+to,
      begin:paragraph.from16,end:paragraph.from16+paragraph.text.length};
  });
  if(items.some(item=>!item))return null;
  const first=items[0],last=items.at(-1),{source,path,composition,project,file}=first;
  if(items.some((item,index)=>item.source!==source||item.path!==path||item.occurrence!==first.occurrence||
    index>0&&(items[index-1].position+items[index-1].node.nodeSize!==item.position||
      source.slice(items[index-1].end,item.begin).trim())))return null;
  const $from=state.doc.resolve(first.position),$to=state.doc.resolve(last.position);
  if(!$from.sameParent($to)||$from.depth!==(composition?1:0))return null;
  const change={from:first.left,to:last.right,insert:serialize({type:'text',text:insert})};
  const draft=source.slice(0,change.from)+change.insert+source.slice(change.to);
  const raw=draft.slice(first.begin,last.end+draft.length-source.length);
  const parsed=importBlocks(raw);
  if(parsed.length>1||parsed.length===1&&parsed[0].type!=='paragraph'||!parsed.length&&raw.trim())return null;
  const nodes=parsed.map(item=>state.schema.nodeFromJSON(item));
  if(!nodes.length&&$from.parent.childCount===items.length)nodes.push(state.schema.nodes.paragraph.create());
  const tr=state.tr.replaceWith(first.position,last.position+last.node.nodeSize,nodes);
  const offset=raw.trim()?change.from+change.insert.length:null;
  const result={source:draft,offset,path};
  if(composition)return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]))?result:null;
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  return projected&&dispatchNativeParagraphChange(state,tr,source,draft,change,projected)?result:null;
}
function forEachNativeDocumentBlock(type,visit){
  if(!sourceView.hidden)return;
  const accepts=typeof type==='function'?type:node=>node.type.name===type;
  const composition=projectDocument.composition;
  editor.state.doc.forEach((node,position,index)=>{
    if(!composition){
      if(accepts(node)){
        const project=projectExplorer?.model,file=project&&project.file(project.activeFileId);
        visit(node,position,projection?.blocks.find(block=>block.index===index&&block.count),
          file?.path??filename,projection?.text,0,file?.id);
      }
      return;
    }
    const region=composition.regions[index];
    if(node.type.name!=='projectRegion'||!region)return;
    const text=composition.sources.get(region.id);
    node.forEach((child,offset,childIndex)=>{
      if(accepts(child))visit(child,position+offset+1,region.projection?.blocks.find(block=>block.index===childIndex&&block.count),
        region.path,text,region.from,region.id);
    });
  });
}
function nativeDrawingTargets(ranges){
  const results=[];
  function collect(node,position,block,path,text,base,fileId){
    if(block?.count!==1||typeof text!=='string'||text.slice(base+block.from,base+block.to)!==block.raw)return;
    for(const range of ranges(block.raw,node.toJSON())){
      const child=range.child===null?node:node.child(range.child);
      let at=position;
      if(range.child!==null){
        at++;
        node.forEach((_,offset,index)=>{if(index===range.child)at+=offset;});
      }
      const blockFrom=base+block.from,blockTo=base+block.to;
      const argument=range.argument&&{from:blockFrom+range.argument.from,to:blockFrom+range.argument.to};
      results.push({position:at,path,text,fileId,blockPosition:position,blockFrom,blockTo,argument,imagePath:range.path,
        from:blockFrom+range.from,to:blockFrom+range.to,
        label:child.attrs.caption||child.attrs.label||path});
    }
  }
  forEachNativeDocumentBlock('documentImage',collect);
  forEachNativeDocumentBlock('subfigures',collect);
  return results;
}
function nativeTikzDrawings(){
  return nativeDrawingTargets(tikzDrawingRanges).map(({position,label})=>({position,label}));
}
function insertNativeDrawing(source,preambleLines){
  const latex=source.trim();
  const [node,...rest]=importBlocks(latex);
  if(rest.length||node?.type!=='documentImage'||!node.attrs.tikzSource)return false;
  const result=insertNativeDocumentBlock(editor.schema.nodeFromJSON(node),latex,preambleLines);
  if(result)nativeTexPreview.refocusTextInput();
  return result;
}
function projectFigureDirectory(project){
  if(!project)return '';
  const ownerPath=project.file(project.mainFileId)?.path??null;
  return graphicsOutputDirectory(projectLayoutPreamble(project,documentParts.start,activeEngine),{ownerPath});
}
async function ensureProjectDirectory(project,directory){
  if(!directory)return;
  let prefix='';
  for(const part of directory.split('/')){
    if(!part)continue;
    prefix=prefix?prefix+'/'+part:part;
    if(project.directories.includes(prefix)||project.files.has(prefix))continue;
    await project.mkdir(prefix);
  }
}
// Inserted figures belong on disk inside the project, not only in the
// in-memory asset map. Place the file in the .tex \graphicspath directory (the
// first literal entry, else the project root) and give the node the stored path.
async function persistProjectImage(file,previousPath,besideMaster=false){
  const project=projectExplorer?.model;
  if(!project)return null;
  const directory=projectFigureDirectory(project)||(besideMaster?project.file(project.mainFileId).path.replace(/(?:^|\/)[^/]*$/,''):'');
  const occupied=new Set([...project.files.keys(),...project.directories].map(path=>path.toLowerCase()));
  const path=availableImagePath(file,previousPath,name=>occupied.has(name.toLowerCase()),directory);
  await ensureProjectDirectory(project,directory);
  const bytes=new Uint8Array(await file.arrayBuffer());
  await project.importAsset(path,bytes);
  if(projectExplorer?.model!==project)return null;
  setProjectAssets(project);
  return path;
}
setProjectAssetPersister(persistProjectImage);
function insertDocumentImage(native=nativeParagraphFormattingActive()){
  if(!native)return insertLocalImage(editor);
  return insertNativeImages(false);
}
function insertNativeImages(grouped,replacement){
  const document=editor.state.doc,project=projectExplorer?.model;
  const current=()=>sourceView.hidden&&editor.state.doc===document&&projectExplorer?.model===project;
  return chooseImageFile(async selected=>{
    if(!current())return;
    const files=grouped?selected:[selected];
    if(files.some(file=>!/^[\p{L}\p{N}_. -]+\.(?:png|jpe?g)$/iu.test(file.name)||file.size>16*1024*1024)){
      sourceView.error(t('原生文档支持不超过 16 MB 的 PNG 和 JPEG。','Native documents support PNG and JPEG images up to 16 MB.'));
      return;
    }
    const imported=[];
    let applied=false;
    try{
      const directory=projectFigureDirectory(project);
      const occupied=new Set(project?[...project.files.keys(),...project.directories].map(path=>path.toLowerCase()):[]);
      const images=files.map(file=>{
        const path=availableImagePath(file,replacement?.imagePath,
          name=>occupied.has(name.toLowerCase())||!project&&Boolean(resolveImageAsset(name)),directory);
        occupied.add(path.toLowerCase());
        return {file,path};
      });
      const {documentImage,subfigures}=editor.schema.nodes;
      const sizes=await Promise.all(images.map(({file})=>fittedImageAttributes(editor,file,{columns:grouped?images.length:1})));
      if(!current())return;
      const nodes=images.map(({path},index)=>documentImage.create({path,...sizes[index]}));
      const latex=serialize((grouped?subfigures.create(null,nodes):nodes[0]).toJSON()).trimEnd();
      const [node,...rest]=importBlocks(latex);
      if(node?.type!==(grouped?'subfigures':'documentImage')||rest.length)return;
      if(project)await ensureProjectDirectory(project,directory);
      if(project)for(const {path,file} of images){
        const bytes=new Uint8Array(await file.arrayBuffer());
        if(!current())return;
        const {id}=await project.importAsset(path,bytes);
        imported.push({id,path});
      }
      if(project)setTimeout(()=>{if(projectExplorer?.model===project)setProjectAssets(project);},0);
      if(!current())return;
      const accepted=replacement?replaceNativeRaster(replacement,images[0].path,project):
        insertNativeDocumentBlock(editor.schema.nodeFromJSON(node),latex);
      if(!accepted)return;
      applied=true;
      if(project)setTimeout(()=>{if(projectExplorer?.model===project)setProjectAssets(project);},0);
      else for(const {path,file} of images)rememberAsset(path,file);
      nativeTexPreview.refocusTextInput();
    }catch(error){
      sourceView.error(error?.message??String(error));
    }finally{
      if(!applied)for(const image of imported){
        if(project.files.get(image.path)?.id!==image.id)continue;
        try{await project.remove(image.id);}
        catch(error){sourceView.error(error?.message??String(error));}
      }
      if(project&&projectExplorer?.model===project)setProjectAssets(project);
    }
  },{multiple:grouped});
}
function replaceNativeRaster(target,path,project){
  const {state}=editor,{text:original,position,blockPosition,blockFrom,blockTo,argument}=target;
  if(!argument||original.slice(argument.from,argument.to)!==target.imagePath)return false;
  const file=target.fileId?project?.files.get(target.path):null;
  if((file?.draft??source())!==original||target.fileId&&file?.id!==target.fileId)return false;
  const before=state.doc.nodeAt(blockPosition);
  const change={...argument,insert:path};
  const draft=original.slice(0,change.from)+path+original.slice(change.to);
  const [parsed,...rest]=importBlocks(draft.slice(blockFrom,blockTo+draft.length-original.length));
  if(!parsed||!before||rest.length||parsed.type!==before.type.name)return false;
  const revised=state.schema.nodeFromJSON(parsed);
  if(revised.childCount!==before.childCount)return false;
  const tr=state.tr.replaceWith(blockPosition,blockPosition+before.nodeSize,revised);
  if(tr.doc.nodeAt(position)?.attrs.path!==path)return false;
  tr.setSelection(NodeSelection.create(tr.doc,position));
  if(projectDocument.composition)return Boolean(file&&dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]])));
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  return Boolean(projected&&dispatchNativeParagraphChange(state,tr,original,draft,change,projected));
}
function editNativeDrawing(position){
  if(!nativeTikzDrawings().some(drawing=>drawing.position===position))return;
  editTikzVisual(editor,position,tr=>{
    if(!tr.docChanged||tr.doc.eq(tr.before))return true;
    if(editor.state.doc!==tr.before)return refuseStandaloneWriteback(t('文档已更改，请重新打开绘图。','The document changed. Reopen the drawing.'));
    // The normal transaction filter owns both project and standalone edits.
    editor.view.dispatch(tr);
    return editor.state.doc!==tr.before;
  });
}
function openNativeMeasuredDrawing(drawing){
  const matches=nativeDrawingTargets(drawing.raster?rasterDrawingRanges:tikzDrawingRanges).filter(target=>target.text===drawing.source&&
    (!drawing.filePath||target.path===drawing.filePath)&&target.from===drawing.from16&&target.to===drawing.to16);
  if(matches.length!==1)return;
  const [{position}]=matches;
  if(drawing.raster){
    const {state}=editor;
    editor.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc,position)));
  }else editNativeDrawing(position);
}
function nativeSourceBlocks(){
  const results=[];
  // A standalone macro preview still owns the same editable source block.
  const standaloneAtom=node=>node.type.name==='paragraph'&&node.childCount===1&&node.firstChild.type.name==='rawInline';
  const directives=new Set(['pageBreak','horizontalRule','appendixStart','matterStart',
    'tableOfContents','listOfFigures','listOfTables','listOfAlgorithms','layoutCommand','counterDirective']);
  const hasSource=node=>['raw','codeBlock'].includes(node.type.name)||directives.has(node.type.name)||standaloneAtom(node)||
    node.type.name==='paragraph'&&node.childCount===1&&node.firstChild.type.name==='lipsum';
  forEachNativeDocumentBlock(hasSource,(node,position,block,path,text,base,fileId)=>{
    if(block?.count!==1||typeof text!=='string'||text.slice(base+block.from,base+block.to)!==block.raw)return;
    const type=node.type.name,raw=block.raw.trim();
    if(type==='codeBlock'){
      const listing=codeListing(block.raw);
      if(!listing)return;
      const from=base+block.from+listing.from,to=base+block.from+listing.to;
      if(text.slice(from,to)===node.textContent)results.push({path,fileId,text,from,to,label:block.raw.slice(0,listing.from).trim(),
        edit:{position,from:base+block.from,to:base+block.to,kind:'code',eol:listing.eol,environment:listing.environment,compact:listing.compact}});
      return;
    }
    const opaque=standaloneAtom(node)?node.firstChild:type==='raw'?node:null;
    if(!raw||opaque&&raw!==opaque.attrs.source?.trim())return;
    const from=base+block.from+block.raw.length-block.raw.trimStart().length,to=from+raw.length;
    const label=raw.split(/\r?\n/,1)[0].slice(0,64);
    const edit=!opaque&&!/[\r\n]/.test(raw)?{position,from,to,kind:'command'}:null;
    results.push({position,path,fileId,text,from,to,label:label===raw?label:`${label}…`,edit});
  });
  return results;
}
async function editNativeSourceContent(block,project,file){
  const {state}=editor,{edit,text,from,to}=block;
  const node=state.doc.nodeAt(edit.position),original=text.slice(from,to);
  const code=edit.kind==='code';
  if(!node||code&&node.textContent!==original)return;
  const value=await promptDialog({
    title:code?t('代码块','Code block'):t('LaTeX 命令','LaTeX command'),value:original,
    multiline:code,codeLanguage:code?(node.attrs.language??null):undefined,
    codeBlockAssistance:config.value.editing.codeBlockAssistance,suggestions:config.value.interface.suggestions,
  });
  if(editor.state.doc!==state.doc||!sourceView.hidden||projectExplorer?.model!==project||
    (file?.draft??source())!==text)return;
  nativeTexPreview.refocusTextInput();
  if(value===null)return;
  const insert=code?value.replace(/\r\n|\r|\n/g,edit.eol):value.trim();
  if(insert===original)return;
  if(code&&insert.includes('\\end{'+edit.environment+'}'))return refuseStandaloneWriteback(t('请在源码中修改此环境的边界。','Edit the environment boundaries in Source.'));
  const replacement=edit.compact && insert ? insert+edit.eol : insert;
  const draft=text.slice(0,from)+replacement+text.slice(to);
  const [parsed,...rest]=importBlocks(draft.slice(edit.from,edit.to+draft.length-text.length));
  if(rest.length||parsed?.type!==node.type.name)return refuseStandaloneWriteback(t('请在源码中修改此环境的边界。','Edit the environment boundaries in Source.'));
  const revised=editor.schema.nodeFromJSON(parsed);
  if(code?revised.textContent!==insert||revised.attrs.language!==node.attrs.language:
    node.type.name==='paragraph'&&(revised.childCount!==1||revised.firstChild.type!==node.firstChild.type))return refuseStandaloneWriteback(t('请在源码中修改此环境的边界。','Edit the environment boundaries in Source.'));
  const tr=editor.state.tr.replaceWith(edit.position,edit.position+node.nodeSize,revised);
  if(projectDocument.composition){
    if(!file||!projectDocument.rebase(currentNativeProjectComposition(),editor.getJSON())||
      !dispatchNativeProjectChange(editor.state,tr,project,new Map([[file.id,draft]])))return refuseStandaloneWriteback(t('源码块已更改，请重新打开。','The source block changed. Reopen it.'));
  }else{
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    if(!projected||!dispatchNativeParagraphChange(editor.state,tr,text,draft,{from,to,insert:replacement},projected))return refuseStandaloneWriteback(t('源码块已更改，请重新打开。','The source block changed. Reopen it.'));
  }
  nativeTexPreview.refocusTextInput();
}
function rawSourceBlockAt(position) {
  if (!sourceView.hidden || typeof position!=='number') return;
  const {doc}=editor.state, at=doc.resolve(position), node=at.nodeAfter;
  if (node?.type.name!=='raw' && node?.type.name!=='rawInline') return;
  const project=projectExplorer?.model;
  if (projectDocument.composition && !projectDocument.rebase(currentNativeProjectComposition(),editor.getJSON())) return;
  const region=projectDocument.composition?.regions[at.index(0)];
  const depth=region?1:0, index=at.index(depth);
  const file=project?.file(region?.id??project.activeFileId);
  const text=file?.draft??source();
  const mapped=region?region.projection:projection?.text===text?projection:sourceProjection(text,editor.getJSON(),{fragment:projectFileKind==='tex'});
  const block=mapped?.blocks.find(b=>b.index<=index && index<b.index+b.count);
  if (!block) return;
  const base=(region?.from??0)+block.from;
  if (text.slice(base,base+block.raw.length)!==block.raw) return;
  const options={engine:activeEngine,environmentDefinitions:currentEnvironmentDefinitions,
    documentClass:documentClassFromSource(doc.attrs.layoutPreamble??''),colors:block.colors,
    macroCommands:block.macroCommands??staticMacroCommands(doc.attrs.layoutPreamble??documentParts.start,currentEnvironmentDefinitions)};
  let offset=base, raw=block.raw, group=block;
  if(node.isInline){
    const path=Array.from({length:at.depth-depth-1},(_,i)=>at.index(depth+1+i));
    const range=ownedInlineRange(block,index-block.index,path,at.parent.toJSON(),at.index(),options);
    if(!range || raw.slice(range.from,range.to)!==node.attrs.source)return;
    offset+=range.from;
    raw=node.attrs.source;
  }else for(let level=depth;level<=at.depth;level++){
    const child=at.node(level).child(at.index(level));
    const owned=child.attrs.source;
    if(group.count>1 || (owned && raw.trim()!==owned.trim())){
      // One TeX block may produce several editor nodes, including identical commands.
      const ranges=new Map();
      const parsed=importBlocks(raw,options,(part,from,to)=>ranges.set(part,{from,to}));
      const range=ranges.get(parsed[at.index(level)-group.index]);
      if (!range || parsed.length!==group.count) return;
      offset+=range.from;
      raw=raw.slice(range.from,range.to);
    }
    if(level===at.depth)break;
    if(['bulletList','orderedList','descriptionList'].includes(child.type.name)){
      const path=Array.from({length:at.depth-level},(_,i)=>at.index(level+1+i));
      const range=listRawRange(raw,path,options.environmentDefinitions);
      if(!range)return;
      offset+=range.from;
      raw=raw.slice(range.from,range.to);
      break;
    }
    // A prior rich edit can have changed the offsets in a snapshot. Resolve
    // against the current file, and require the same owner and child count.
    const [current,...rest]=importBlocks(raw,options);
    if(rest.length||current?.type!==child.type.name||current.content?.length!==child.childCount)return;
    const owner=current.attrs?.environmentSource;
    if(!owner || raw.trim()!==owner.source.trim())return;
    offset+=(raw.length-raw.trimStart().length)-(owner.source.length-owner.source.trimStart().length);
    raw=owner.source;
    const next=at.index(level+1);
    group=owner.parts.find(part=>part.index<=next && next<part.index+part.count);
    if(!group)return;
    offset+=group.from;
    raw=raw.slice(group.from,group.to);
  }
  const spelling=raw.trim();
  if(!spelling || spelling!==node.attrs.source.trim())return;
  const from=offset+raw.length-raw.trimStart().length;
  if(text.slice(from,from+spelling.length)!==spelling)return;
  return {position,text,from,to:from+spelling.length,path:file?.path??filename,fileId:file?.id,
    blockFrom:base,blockTo:base+block.raw.length,options,
    docFrom:at.posAtIndex(block.index,depth),docTo:at.posAtIndex(block.index+block.count,depth)};
}
function replaceRawBlock(block,insert) {
  const {state}=editor, node=state.doc.nodeAt(block.position);
  const project=projectExplorer?.model, file=block.fileId ? project?.files.get(block.path) : null;
  if (!['raw','rawInline'].includes(node?.type.name) || (block.fileId && file?.id!==block.fileId) ||
      (file?.draft??source())!==block.text) return false;
  const draft=block.text.slice(0,block.from)+insert+block.text.slice(block.to);
  // Reparse the owning block so enclosing environments receive their updated source snapshot.
  const blockSource=block.text.slice(block.blockFrom,block.from)+insert+block.text.slice(block.to,block.blockTo);
  const nodes=importEditorBlocks(blockSource,block.options).map(value=>editor.schema.nodeFromJSON(value));
  const tr=state.tr.replaceWith(block.docFrom,block.docTo,nodes);
  // Replacing an enclosing container maps its entire interior to the end.
  // Keep a cursor in the edited child, or in an untouched sibling at the
  // same relative position on its own side of the replacement.
  const {selection}=state;
  if(selection.from>=block.docFrom&&selection.to<=block.docTo){
    const delta=tr.doc.content.size-state.doc.content.size;
    const anchor=block.position,end=anchor+node.nodeSize;
    if(selection instanceof TextSelection&&(selection.to<=anchor||selection.from>=end)){
      const shift=selection.from>=end?delta:0;
      if(selection.from+shift>=block.docFrom&&selection.to+shift<=block.docTo+delta){
        const a=tr.doc.resolve(selection.anchor+shift),b=tr.doc.resolve(selection.head+shift);
        if(a.parent.inlineContent&&b.parent.inlineContent)tr.setSelection(TextSelection.create(tr.doc,a.pos,b.pos));
      }
    }else{
      const pos=Math.min(anchor,tr.doc.content.size);
      tr.setSelection(tr.doc.nodeAt(pos)?.type.name==='raw'?NodeSelection.create(tr.doc,pos):Selection.near(tr.doc.resolve(pos)));
    }
  }
  const composition=projectDocument.composition;
  if (composition) {
    if (!file) return false;
    if(composition.repeatedFiles.has(file.id)){
      const at=state.doc.resolve(block.position);
      const selected=at.index(0), region=composition.regions[selected], start=at.start(1);
      state.doc.forEach((_,pos,index)=>{
        const other=composition.regions[index];
        if(index===selected || other.id!==region.id || other.from!==region.from || other.to!==region.to)return;
        const delta=pos+1-start;
        tr.replaceWith(tr.mapping.map(block.docFrom+delta),tr.mapping.map(block.docTo+delta),nodes);
      });
    }
    return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]));
  }
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  if(!projected || !dispatchNativeParagraphChange(state,tr,block.text,draft,{from:block.from,to:block.to,insert},projected))return false;
  documentAuthored=false;
  return true;
}
async function openNativeSourceBlock(block,mode){
  if(!sourceView.hidden)return;
  const project=projectExplorer?.model;
  const file=block.fileId?project?.files.get(block.path):null;
  if(block.fileId&&file?.id!==block.fileId)return;
  if((file?.draft??source())!==block.text)return;
  if(block.edit&&!mode)return editNativeSourceContent(block,project,file);
  setSourceMode(true);
  if(sourceView.hidden)return;
  if(file&&project.activeFileId!==file.id){
    await projectExplorer.openFile(file.id);
    if(projectExplorer.model!==project||project.activeFileId!==file.id)return;
  }
  if(!sourceView.hidden&&sourceView.value===block.text){
    if(mode){
      sourceView.setSplit(mode==='split');
      if(projectExplorer?.active)projectWorkspace.select(mode,projectFileKind);
    }
    sourceView.select(block.from,block.to);
  }
}
function nativeProjectEntry(project){
  const main=project.file(project.mainFileId),active=project.file(project.activeFileId);
  const composition=projectDocument.compose(project,main.id,{boundariesOnly:true,engine:activeEngine});
  if(active.id===main.id||active.kind!=='tex'||composition.sources.has(active.id))
    return {file:main,composition};
  const wrapFragment=!parseDocument(active.draft);
  if(wrapFragment&&!parseDocument(main.draft))return {file:main,composition};
  return {file:active,wrapFragment,composition:projectDocument.compose(project,active.id,{boundariesOnly:true,engine:activeEngine})};
}
function canStartNativeText(){
  if(!sourceView.hidden||projectDocument.composition||editor.state.doc.childCount!==1)return false;
  const paragraph=editor.state.doc.firstChild,project=projectExplorer?.model;
  if(paragraph?.type.name!=='paragraph'||paragraph.content.size)return false;
  const entry=project&&nativeProjectEntry(project);
  if(entry&&entry.file.id!==project.activeFileId)return false;
  const value=source();
  const document=parseDocument(value,{fragment:entry?.wrapFragment});
  return Boolean(document&&value.slice(document.start.length,value.length-document.end.length).trim()==='');
}
function newNativeMath(text,display,numbering){
  if(!text.trim()||/[\r\n]/.test(text))return null;
  const model=projectMath(text);
  if(!model.supported)return null;
  const delimiter=numbering==='equation'?'equation':display?'\\[':'$';
  const [open,close]=delimiter==='equation'?['\\begin{equation}','\\end{equation}']:
    display?['\\[','\\]']:['$','$'];
  const empty=model.slots.find(slot=>['numerator','denominator','radicand','degree','superscript','subscript','cell']
    .includes(slot.role)&&slot.raw.length===0);
  const operator=model.atoms.find(atom=>nativeOperatorBody(model,atom)?.slot.raw==='');
  const node=editor.schema.nodes[display?'mathBlock':'math'].create({latex:text,display,delimiter});
  return {node,open,close,initial:empty?.from16??operator?.to16??text.length};
}
function focusRichMath(field,point){
  if(!field.isConnected || !editor.view.dom.contains(field))return false;
  focusMathKeyboard(field);
  const position=field.getOffsetFromPoint?.(point.left,point.top);
  if(Number.isInteger(position)&&position>=0)field.position=position;
  return true;
}
ctexControl=installEnableCtex({getSource:ctexEffectiveSource,setEnabled:updateCtexEnabled});
nativeTexPreview=installNativeTexPreview({host:statusItems,before:null,primary:desktopEngineToggle()||nativeWorkspaceRequested(),documentZoom:Number(zoom.value),
  richEditor:editor.view.dom,
  compiledLayout:typesetPagination?.compiledLayout,
  reconcileProse:(doc,frame,pages)=>typesetPagination?.reconcileProse(doc,frame,pages),
  titleContext:nativeTitleContext,commitTitle:commitNativeTitle,
  appendTableRow:()=>editNativeTable('appendRow'),
  titleBodyParagraph:()=>{
    if(projectExplorer?.active||!nativeTitleContext()?.model?.onlyTitle)return null;
    const {state}=editor;
    if(state.doc.firstChild?.type.name!=='layoutCommand'||state.doc.firstChild.attrs.command!=='\\maketitle')return null;
    if(state.doc.childCount===1){
      const tr=state.tr.insert(state.doc.content.size,editor.schema.nodes.paragraph.create());
      const draft=source(),verified=sourceProjection(draft,tr.doc.toJSON());
      if(!verified)return null;
      editor.view.dispatch(tr.setMeta('addToHistory',false).setMeta('standaloneParagraph',{draft,changes:[],projection:verified}));
    }
    const tail=editor.state.doc.lastChild;
    return tail.type.name==='paragraph'&&!tail.content.size?editor.view.nodeDOM(editor.state.doc.content.size-tail.nodeSize):null;
  },
  createRichPositionIndex:()=>nativeParagraphIndex(editor),
  focusRichMath,
  focusRichOffset:(element,offset,extend=false)=>{
    if(!editor.view.dom.contains(element))return false;
    const pos=editor.view.posAtDOM(element,0),node=editor.state.doc.resolve(pos).parent;
    if(!node.isTextblock||offset<0||offset>node.content.size)return false;
    const head=pos+offset,anchor=extend?editor.state.selection.anchor:head;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc,anchor,head)).setMeta('addToHistory',false));
    editor.view.focus();
    return true;
  },
  focusRichPage:(page,x,y,{clientX,clientY},empty,show)=>{
    const sheet=documentPage.querySelector('.document-sheets')?.children[page-1]??documentPage;
    const rect=sheet.getBoundingClientRect();
    const left=rect.left+x*rect.width,top=rect.top+y*rect.height;
    // When the capture has no semantic hit, only enter a visible text run.
    // posAtCoords alone snaps blank paper to the nearest paragraph.
    let block=empty?editor.view.dom.firstElementChild:null;
    let emptyStart=null;
    let trailing=null;
    if(!block){
      for(const candidate of editor.view.dom.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,.math-display')){
        const bounds=candidate.getBoundingClientRect();
        if(clientY>=bounds.top&&clientY<=bounds.bottom&&candidate.matches('p')&&!candidate.textContent){
          const start=editor.view.posAtDOM(candidate,0);
          if(!editor.state.doc.resolve(start).parent.content.size){
            // TeX has no ink for an empty line. Hit its live caret in viewport coordinates.
            const caret=editor.view.coordsAtPos(start),halfHeight=(caret.bottom-caret.top)/2;
            const onPage=caret.top>=rect.top&&caret.top<rect.bottom;
            if(onPage&&halfHeight>0&&Math.abs(clientX-caret.left)<=halfHeight&&clientY>=caret.top&&clientY<=caret.bottom){
              block=candidate;emptyStart=start;break;
            }
            continue;
          }
        }
        if(left<bounds.left||top<bounds.top||top>bounds.bottom)continue;
        if(!candidate.matches('.math-display') && !candidate.closest('td,th')){
          const end=visualLineEnd(editor.view,candidate,left,top);
          if(end && (!trailing || bounds.left>trailing.left))
            trailing={element:candidate,left:bounds.left,pos:editor.view.posAtDOM(candidate,0)+end.offset};
        }
        if(left>bounds.right)continue;
        if(candidate.matches('.math-display')){block=candidate;break;}
        const range=document.createRange();
        range.selectNodeContents(candidate);
        if([...range.getClientRects()].some(r=>left>=r.left&&left<=r.right&&top>=r.top&&top<=r.bottom)){
          block=candidate;break;
        }
      }
    }
    if(!block && trailing){block=trailing.element;emptyStart=trailing.pos;}
    if(!block)return null;
    // Revealing the editing overlay can move the block relative to its page.
    // Preserve the point within that block for both prose and math.
    const before=block.getBoundingClientRect();
    show(block);
    const aligned=block.getBoundingClientRect();
    const point={left:aligned.left+left-before.left,top:aligned.top+top-before.top};
    const field=document.elementFromPoint(point.left,point.top)?.closest('math-field')??
      (block.matches('.math-display')?block.querySelector('math-field'):null);
    if(field && block.contains(field)){
      focusRichMath(field,point);
      return;
    }
    const pos=emptyStart??(empty?editor.view.posAtDOM(block,0):editor.view.posAtCoords(point)?.pos);
    if(pos==null)return;
    const resolved=editor.state.doc.resolve(pos);
    if(!resolved.parent.isTextblock || editor.view.nodeDOM(resolved.before())!==block)return;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc,pos)).setMeta('addToHistory',false));
    editor.view.focus();
  },
  isDocumentMode:()=>sourceView.hidden&&!startPage?.open,
  splitHost:()=>!startPage?.open&&!sourceView.hidden&&sourceView.split&&projectFileKind!=='bib'?sourceView.previewHost:null,
  getSource:()=>{
    const project=projectExplorer?.model;
    if(!projectExplorer?.active)return sourceView.hidden?source():sourceView.value;
    const {file,wrapFragment}=nativeProjectEntry(project);
    // A separately opened fragment inherits the main document's preamble,
    // exactly as it does in the native project snapshot.
    return (wrapFragment?project.file(project.mainFileId):file).draft;
  },
  getSnapshot:async()=>{
    if(projectExplorer?.active){
      const project=projectExplorer.model;
      if(!sourceView.hidden)sourceView.flush();
      else editor.view.domObserver.flush();
      projectExplorer.changed();
      const active=project.activeFileId,{file,composition,wrapFragment}=nativeProjectEntry(project);
      const {path,draft}=project.file(active), doc=editor.state.doc, composingView=projectDocument.composition;
      const sourceMap=projection;
      const snapshot=await nativeProjectSnapshot(project,{useModelAssets:true,includeGeneratedInputs:true,
        entryFileId:file.id,wrapFragment});
      if(projectExplorer.model!==project||project.activeFileId!==active)
        throw new Error(t('工程已改变，请重试。','Project changed; retry the preview.'));
      const richBindings=sourceView.hidden && editor.state.doc===doc ? richSourceMap(editor.view,{
        path,source:draft,projection:sourceMap,composition:composingView,
        prefix:wrapFragment?snapshot.fragment?.start:''
      }) : null;
      return {...snapshot,richBindings,richDocument:richBindings ? doc : null,
        editablePaths:new Set(composition.regions.map(region=>region.path))};
    }
    if(projectFileKind==='bib')throw new Error(t('请打开 .tex 文档。','Open a .tex document.'));
    // Source bindings, selection offsets and the compiler must address the
    // same bytes. New documents acquire their packages during serialization.
    // An opened document already has an authored preamble.
    const text=sourceView.hidden?source():sourceView.value;
    const doc=editor.state.doc;
    const richBindings=sourceView.hidden ? richSourceMap(editor.view,{path:'main.tex',source:text,projection}) : null;
    return {...await nativeAttachedSnapshot(text,projectAssets(),{filename,engine:forcedEngine()??activeEngine}),richBindings,richDocument:richBindings ? doc : null};
  },
  isComposing:()=>editor.view.composing||sourceView.composing,
  listTikzDrawings:nativeTikzDrawings,
  listSourceBlocks:nativeSourceBlocks,
  openSourceBlock:openNativeSourceBlock,
  editTikzDrawing:editNativeDrawing,
  openMeasuredDrawing:openNativeMeasuredDrawing,
  navigateReference:navigateNativeReference,
  focusImage:path=>{
    if(!sourceView.hidden)return;
    const matches=[];
    editor.state.doc.descendants((node,position)=>{
      if(node.type.name!=='documentImage')return;
      const sourcePath=stagedRasterPath(node.attrs.path);
      if(sourcePath&&(sourcePath===path||sourcePath===path.replace(/\.(?:png|jpe?g)$/i,'')))
        matches.push(position);
      return false;
    });
    if(matches.length!==1)return;
    const {state}=editor;
    editor.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc,matches[0])));
  },
  continuationRegion:caret=>{
    if(!caret||!sourceView.hidden)return null;
    const composition=currentNativeProjectComposition();
    const owner=caret.formula??caret.paragraph;
    if(!composition||!owner.filePath)return null;
    const visible=nativeSelectionComposition(composition);
    const index=visible.regions.findIndex(region=>region.path===owner.filePath&&
      (region.occurrence??0)===(owner.occurrence??0)&&region.from<=caret.docOffset&&region.to>=caret.docOffset&&
      visible.sources.get(region.id)===owner.source);
    const parent=visible.content[index]?.attrs.trail?.at(-1);
    if(!parent)return null;
    const next=visible.regions.slice(index+1).find(region=>region.path===parent);
    const continuation=next&&composition.regions.find(region=>region.id===next.id&&region.from===next.from&&region.to===next.to);
    if(!continuation)return null;
    return {...continuation,occurrence:next.occurrence,empty:Boolean(emptyContinuation(continuation,composition,editor.state.doc))};
  },
  nativeTextEnvironment,continueNativeTextEnvironment,
  commitMixedSelection:editNativeMixedSelection,
  selectionRegions:()=>{
    const composition=nativeSelectionComposition(currentNativeProjectComposition());
    return composition?.regions.map((region,index)=>({...region,trail:composition.content[index]?.attrs.trail}));
  },
  foldedFiles:()=>projectPresentation?.foldedFiles()??[],
  serializeTextSelection:()=>editor.view.serializeForClipboard(editor.state.selection.content()).dom.innerHTML,
  commitInlinePaste:(first,last,html,mode)=>{
    if(first?.kind!=='text'||first.paragraph!==last?.paragraph)return null;
    const {paragraph}=first,{state}=editor;
    if(paragraph.heading||paragraph.tableCell||paragraph.container)return null;
    const target=nativeProsePosition(paragraph,first.local,last.local);
    if(!target||target.range.endpoints.start.marks?.length||target.range.endpoints.end.marks?.length)return null;
    const parsed=new DOMParser().parseFromString(html,'text/html');
    const slice=ProseMirrorParser.fromSchema(state.schema).parseSlice(parsed.body);
    const fragment=slice.content.childCount===1&&slice.content.firstChild.type.name==='paragraph'
      ?slice.content.firstChild.content:slice.content;
    if(!fragment.childCount||fragment.content.some(node=>!node.isText&&
       (node.type.name!=='math'||node.attrs.display||!projectMath(node.attrs.latex).supported)))return null;
    const keptMarks=new Set(mode==='merge'?['bold','italic','underline','strike']:
      ['bold','italic','underline','strike','code','superscript','subscript','smallcaps','textCommand','textStyle']);
    const content=Fragment.fromArray(fragment.content.map(node=>node.mark(node.marks.filter(mark=>keptMarks.has(mark.type.name)))));
    if(!content.content.some(node=>node.type.name==='math'||node.marks.length))return null;
    const insert=content.content.map(node=>serialize(node.toJSON())).join('');
    if(!insert||resolvePackages(documentParts.start,insert).length)return null;
    const {from:start,to:end}=target.range;
    const tr=state.tr.replaceWith(start,end,content);
    tr.setSelection(TextSelection.create(tr.doc,start+content.size));
    const from=first.docOffset,to=last.docOffset,source=paragraph.source;
    const draft=source.slice(0,from)+insert+source.slice(to),endOffset=from+insert.length;
    const fragmentSource=projectFileKind==='tex';
    const mixed=projectMixedDocument(draft,{fragment:fragmentSource,filePath:paragraph.filePath});
    const candidate=mixed?.paragraphs.find(next=>next.from16===paragraph.from16);
    if(!candidate)return null;
    const local=endOffset-candidate.from16;
    const direct=candidate.runs.some(run=>local>=run.from16&&local<=run.to16&&
      (!run.offsets||run.offsets.includes(local-run.from16)));
    const stop=direct?local:candidate.glyphs.findLast(glyph=>glyph.to16<=local)?.to16;
    if(stop===undefined)return null;
    const offset=candidate.from16+stop;
    if(target.composition){
      const updates=projectDocument.changes(tr.doc.toJSON());
      if(updates?.get(target.file.id)!==draft)return null;
      for(const [id,text] of updates)if(id!==target.file.id&&text!==target.project.file(id).draft)return null;
      editor.view.dispatch(closeHistory(tr));
      return editor.state.doc===state.doc?null:{source:draft,offset,path:paragraph.filePath};
    }
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:fragmentSource});
    const caret=offset-candidate.from16;
    if(!nativeEditorRange({doc:tr.doc,projection:projected,paragraph:candidate,from:caret,to:caret}))return null;
    return dispatchNativeParagraphChange(state,tr,source,draft,{from,to,insert},projected)
      ?{source:draft,offset,path:paragraph.filePath}:null;
  },
  selectText:(anchor,head)=>{
    if(!anchor||!head)return false;
    if(anchor.paragraph!==head.paragraph){
      if(!sameTable(anchor,head))return false;
      const {state}=editor;
      const address=stop=>{
        const target=nativeProsePosition(stop.paragraph,stop.local,stop.local);
        if(!target)return null;
        const pos=state.doc.resolve(target.range.from);
        return ['tableCell','tableHeader'].includes(pos.node(pos.depth-1).type.name)?pos.before(pos.depth-1):null;
      };
      const from=address(anchor),to=address(head);
      if(from===null||to===null)return false;
      const selected=CellSelection.create(state.doc,from,to);
      if(!selected.eq(state.selection))editor.view.dispatch(state.tr.setSelection(selected).setMeta('addToHistory',false));
      return true;
    }
    const forward=anchor.local<=head.local;
    const position=nativeProsePosition(head.paragraph,Math.min(anchor.local,head.local),Math.max(anchor.local,head.local));
    if(!position)return false;
    const {from,to}=position.range;
    const {state}=editor;
    const selection=TextSelection.create(state.doc,forward?from:to,forward?to:from);
    if(!selection.eq(state.selection))editor.view.dispatch(state.tr.setSelection(selection).setMeta('addToHistory',false));
    return true;
  },
  canStartText:canStartNativeText,
  continuePendingProse:(expected,offset,action)=>{
    if(projectExplorer?.active||!sourceView.hidden||expected!==importedSource||!Number.isInteger(offset))return null;
    const {state}=editor,{$from,empty}=state.selection;
    const paragraph=$from.parent;
    if(!empty||$from.depth!==1||paragraph.type.name!=='paragraph'||
      paragraph.content.content.some(node=>!node.isText||node.marks.length))return null;
    const pos=$from.pos;
    let from=pos,to=pos;
    if(action.backward===true){
      const previous=[...paragraph.textContent.slice(0,$from.parentOffset)].at(-1);
      if(!previous)return null;
      from-=previous.length;
    }else if(action.backward===false){
      const next=[...paragraph.textContent.slice($from.parentOffset)][0];
      if(!next)return null;
      to+=next.length;
    }
    const tr=action.insert?state.tr.insertText(action.insert,from,to):state.tr.delete(from,to);
    const prepared=standaloneParagraphDraft(expected,projection,importedSnapshot,
      state.doc.toJSON(),tr.doc.toJSON(),$from.index(0));
    if(!prepared)return null;
    const nextOffset=offset+prepared.draft.length-expected.length;
    if(nextOffset<0||nextOffset>prepared.draft.length)return null;
    editor.view.dispatch(tr.setMeta('standaloneParagraph',prepared));
    return editor.state.doc===tr.doc?{source:prepared.draft,offset:nextOffset}:null;
  },
  initialPageMetrics:()=>pageMetrics(pageSetup),
  onHeaderFooterPaper:region=>region?headerFooterPanel.focusRegion(region):closeHeaderFooter({focus:false}),
  commitHardBreak:(first,last,text)=>{
    if(first?.kind!=='text'||first.paragraph!==last?.paragraph)return null;
    const {paragraph}=first,{source,filePath:path}=paragraph;
    if(paragraph.heading||paragraph.tableCell||paragraph.container||paragraph.wrapped||
      !paragraph.text.slice(0,first.local).trim()||/[\r\n]/.test(text))return null;
    const target=nativeProsePosition(paragraph,first.local,last.local);
    if(!target||target.range.endpoints.start!==target.range.endpoints.end||target.range.marks?.length)return null;
    if(!text&&last.local===paragraph.text.length)return {awaitingText:true};
    const {state}=editor,{range,composition,project,file}=target;
    const next=state.schema.nodes.hardBreak.create();
    const replacement=text?Fragment.fromArray([next,state.schema.text(text)]):next;
    const tr=state.tr.replaceWith(range.from,range.to,replacement);
    tr.setSelection(TextSelection.create(tr.doc,range.from+next.nodeSize+text.length));
    const from=first.docOffset,to=last.docOffset;
    const eol=eolAt(source,from);
    const insert='\\\\'+eol+serialize({type:'text',text});
    const draft=source.slice(0,from)+insert+source.slice(to);
    const applied=composition?dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]])):
      dispatchVerifiedNativeProse(state,tr,source,draft,{from,to,insert},range.match.index);
    return applied?{source:draft,offset:from+insert.length,path}:null;
  },
  commitInitialMath:(text,display,numbering)=>{
    if(!canStartNativeText())return null;
    const prepared=newNativeMath(text,display,numbering);
    if(!prepared)return null;
    const {state}=editor,original=source(),fragment=projectFileKind==='tex';
    const document=parseDocument(original,{fragment});
    if(!document)return null;
    const {node,open,close,initial}=prepared;
    const from=document.start.length;
    const eol=!document.end&&from===original.length?'':eolAt(original,from);
    const bracketDisplay=display&&open==='\\['&&close==='\\]';
    const insert=bracketDisplay?open+eol+text+eol+close+eol:open+text+close+eol;
    let draft=original.slice(0,from)+insert+original.slice(from),change={from,to:from,insert};
    const dependency=nativePackagePatch(original,text);
    if(dependency===false)return null;
    const shift=dependency?.delta??0;
    if(dependency){
      draft=draft.slice(0,dependency.from)+dependency.insert+draft.slice(dependency.to);
      [change]=textPatch(original,draft);
    }
    const tr=state.tr;
    if(display)tr.insert(0,node).setSelection(NodeSelection.create(tr.doc,0));
    else tr.insert(1,node).setSelection(TextSelection.create(tr.doc,2));
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment});
    if(!projected?.blocks.some(block=>block.editable&&block.from<=from+shift&&block.to>=from+shift+insert.trimEnd().length))return null;
    const project=projectExplorer?.model;
    const path=project?.file(project.activeFileId).path;
    return dispatchNativeParagraphChange(state,tr,original,draft,change,projected)
      ?{source:draft,offset:from+shift+open.length+(bracketDisplay?eol.length:0)+initial,path}:null;
  },
  commitInitialText:(text,region,continuing=false)=>{
    if(region){
      if(!text.trim()||/[\r\n]/.test(text))return null;
      const {state}=editor,project=projectExplorer?.model,composition=currentNativeProjectComposition();
      const target=emptyContinuation(region,composition,state.doc);
      if(!target||!project||!projectDocument.rebase(composition,editor.getJSON()))return null;
      const tr=state.tr.insertText(text,target.start);
      tr.setSelection(TextSelection.create(tr.doc,target.start+text.length));
      const updates=projectDocument.changes(tr.doc.toJSON());
      const draft=updates?.get(region.id);
      if(!draft||draft===target.source)return null;
      for(const [id,value] of updates)if(id!==region.id&&value!==project.file(id).draft)return null;
      const tail=region.to+draft.length-target.source.length;
      if(!draft.startsWith(target.source.slice(0,region.from))||draft.slice(tail)!==target.source.slice(region.to))return null;
      const candidate=projectMixedDocument(draft,{fragment:true,filePath:region.path})?.paragraphs.find(paragraph=>
        paragraph.from16>=region.from&&paragraph.from16+paragraph.text.length<=tail);
      if(!candidate?.glyphs.length)return null;
      const offset=candidate.from16+candidate.glyphs.at(-1).to16;
      editor.view.dispatch(closeHistory(tr));
      return editor.state.doc===state.doc?null:{source:draft,offset,path:region.path};
    }
    if(!text||/[\r\n]/.test(text))return null;
    const {state}=editor;
    const paragraph=state.doc.firstChild;
    if(continuing){
      if(projectExplorer?.active||!sourceView.hidden||state.doc.childCount!==1||
        paragraph?.type.name!=='paragraph'||!paragraph.content.content.every(node=>node.isText&&!node.marks.length)||
        !paragraph.textContent)return null;
    }else if(!text.trim()||!canStartNativeText())return null;
    const end=1+paragraph.content.size;
    const tr=state.tr.insertText(text,end);
    tr.setSelection(TextSelection.create(tr.doc,end+text.length));
    const prepared=standaloneParagraphDraft(importedSource,projection,importedSnapshot,
      state.doc.toJSON(),tr.doc.toJSON(),0);
    const project=projectExplorer?.model;
    const path=project?.file(project.activeFileId).path;
    const first=prepared&&projectTextDocument(prepared.draft,{filePath:path,fragment:projectFileKind==='tex',
      keepThrough:continuing?prepared.changes[0].from+prepared.changes[0].insert.length:0})?.paragraphs[0];
    if(!first)return null;
    const offset=first.from16+first.text.length;
    tr.setMeta('standaloneParagraph',prepared);
    editor.view.dispatch(continuing?tr:closeHistory(tr));
    return editor.state.doc===state.doc?null:{source:prepared.draft,offset,path};
  },
  commitParagraphBreak:(paragraph,from,to,text)=>{
    const theorem=paragraph.container?.type==='theoremBlock';
    const environment=paragraph.container?.type==='blockquote';
    const list=isNativeListParagraph(paragraph);
    const columns=paragraph.container?.type==='multiColumn';
    const mixed=paragraph.parts.length!==1;
    if(paragraph.tableCell||paragraph.container&&!theorem&&!environment&&!list&&!columns||
       mixed&&(paragraph.container||paragraph.heading||paragraph.wrapped)||!from||/[\r\n]/.test(text))return null;
    if(paragraph.heading&&(!Number.isInteger(paragraph.headingEnd)||from!==to||to!==paragraph.text.length))return null;
    if(projectDocument.composition&&!projectDocument.rebase(currentNativeProjectComposition(),editor.getJSON()))return null;
    const target=nativeProsePosition(paragraph,from,to);
    if(!target)return null;
    const {range,project,composition,file}=target,{state}=editor;
    if(range.endpoints.start!==range.endpoints.end||range.endpoints.start.marks?.length)return null;
    if(!text&&to===paragraph.text.length)return {awaitingText:true};
    if(text&&!text.trim())return null;
    if(list)return splitNativeListItem(state,target,paragraph,from,to,text);
    const newline=paragraph.source.includes('\r\n')?'\r\n':'\n';
    const raw=serialize({type:'text',text});
    const start=paragraph.headingEnd??paragraph.from16+from,end=paragraph.headingEnd??paragraph.from16+to;
    const proseEnd=paragraph.from16+paragraph.text.length;
    const wrapper=paragraph.wrapped&&paragraph.wrapperEnd>proseEnd;
    if(wrapper&&paragraph.container)return null;
    const close=wrapper?paragraph.source.slice(proseEnd,paragraph.wrapperEnd):'';
    const insert=close+newline+newline+raw;
    const change={from:start,to:wrapper?paragraph.wrapperEnd:end,
      insert:insert+(wrapper?paragraph.source.slice(end,proseEnd):'')};
    const draft=paragraph.source.slice(0,change.from)+change.insert+paragraph.source.slice(change.to);
    const at=state.doc.resolve(range.from);
    const parent=environment?at.before(at.depth-1):null;
    const tr=state.tr;
    if(range.to>range.from)tr.delete(range.from,range.to);
    tr.split(range.from,1,[{type:editor.schema.nodes.paragraph}]);
    const next=range.from+2;
    if(text)tr.insertText(text,next);
    if(environment&&!refreshNativeTextEnvironment(tr,parent,range.match.sourceBlock,paragraph.source,change,composition?null:documentClassFromSource(documentParts?.start??'')))return null;
    tr.setSelection(TextSelection.create(tr.doc,next+text.length));
    const offset=change.from+insert.length;
    if(columns)return commitNativeContainerDraft(state,tr,target,paragraph,change,offset);
    if(composition){
      const drafts=projectDocument.changes(tr.doc.toJSON());
      if((wrapper||environment||mixed)&&drafts?.get(file.id)!==draft)return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]))
        ?{source:draft,offset,path:paragraph.filePath}:null;
      if(drafts?.get(file.id)!==draft)return null;
      for(const [id,value] of drafts)if(id!==file.id&&value!==project.file(id).draft)return null;
      editor.view.dispatch(closeHistory(tr));
      return editor.state.doc===state.doc?null:{source:draft,offset,path:paragraph.filePath};
    }
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    if(mixed){
      const index=range.match.index;
      const owner=projection?.blocks.find(block=>block.index===index&&block.count===1&&block.from<=start&&block.to>=end);
      if(!owner)return null;
      const fragmentSource=draft.slice(owner.from,owner.to+draft.length-paragraph.source.length);
      const revised=parseDocument(fragmentSource,{fragment:true})?.blocks.flatMap(importBlocks);
      if(revised?.length!==2||revised.some((value,position)=>!state.schema.nodeFromJSON(value).eq(tr.doc.child(index+position))))return null;
    }
    if(theorem){
      const patches=richSourceChanges(projection,tr.doc.toJSON());
      const owner=projectTextDocument(draft,{filePath:paragraph.filePath,fragment:projectFileKind==='tex'})?.paragraphs.find(next=>(
        next.from16<=offset&&offset<=next.from16+next.text.length&&next.container?.type==='theoremBlock'));
      if(!projected||patches?.length!==1||!owner||
        paragraph.source.slice(0,patches[0].from)+patches[0].insert+paragraph.source.slice(patches[0].to)!==draft)return null;
    }else if(!environment&&!projected?.blocks.some(block=>block.index===tr.doc.resolve(next).index(0)&&
        block.from<=offset&&block.to>=offset&&block.editable))return null;
    if(!projected)return null;
    return dispatchNativeParagraphChange(state,tr,paragraph.source,draft,change,projected)
      ?{source:draft,offset,path:paragraph.filePath}:null;
  },
  commitParagraphJoin:(first,last,text='')=>{
    if(first?.kind!=='text'||last?.kind!=='text'||first.paragraph===last.paragraph||
      first.paragraph.filePath!==last.paragraph.filePath||first.paragraph.source!==last.paragraph.source||
      first.paragraph.occurrence!==last.paragraph.occurrence||
      /[\r\n]/.test(text))return null;
    if(!text&&isNativeListParagraph(first.paragraph)&&isNativeListParagraph(last.paragraph)){
      if(projectDocument.composition&&!projectDocument.rebase(currentNativeProjectComposition(),editor.getJSON()))return null;
      return joinNativeListItems(first,last,first.docOffset,last.docOffset);
    }
    const theorem=first.paragraph.container?.type==='theoremBlock'&&last.paragraph.container?.type==='theoremBlock';
    const environment=first.paragraph.container?.type==='blockquote'&&last.paragraph.container?.type==='blockquote';
    const columns=first.paragraph.container?.type==='multiColumn'&&last.paragraph.container?.type==='multiColumn';
    const mixed=first.paragraph.parts.length!==1||last.paragraph.parts.length!==1;
    for(const stop of [first,last]){
      const {paragraph}=stop;
      if(paragraph.heading||paragraph.tableCell||paragraph.container&&!theorem&&!environment&&!columns||
        mixed&&(paragraph.container||paragraph.wrapped))return null;
    }
    const from=first.docOffset,to=last.docOffset,source=first.paragraph.source;
    const gap=source.slice(first.paragraph.from16+first.paragraph.text.length,last.paragraph.from16);
    if(!(first.paragraph.text.slice(0,first.local)+text+last.paragraph.text.slice(last.local)).trim())return null;
    if(projectDocument.composition&&!projectDocument.rebase(currentNativeProjectComposition(),editor.getJSON()))return null;
    const left=nativeProsePosition(first.paragraph,first.local,first.local);
    const right=nativeProsePosition(last.paragraph,last.local,last.local);
    if(!left||!right||left.range.endpoints.start.marks?.length||right.range.endpoints.start.marks?.length)return null;
    const {state}=editor;
    const start=state.doc.resolve(left.range.from),end=state.doc.resolve(right.range.from),depth=start.depth-1;
    if(end.depth!==start.depth||start.start(depth)!==end.start(depth))return null;
    const middle=start.node(depth).content.content.slice(start.index(depth)+1,end.index(depth));
    const explicitBreak=environment&&/^\s*\\par\s*$/.test(gap);
    if((theorem||environment)&&middle.length||!explicitBreak&&!matchesParagraphGap(gap,middle.map(node=>node.toJSON())))return null;
    const tr=state.tr.insertText(text,left.range.from,right.range.from);
    const insert=serialize({type:'text',text}),offset=from+insert.length;
    const change={from,to,insert};
    if(environment&&!refreshNativeTextEnvironment(tr,start.before(depth),left.range.match.sourceBlock,source,change,left.composition?null:documentClassFromSource(documentParts?.start??'')))return null;
    tr.setSelection(TextSelection.create(tr.doc,left.range.from+text.length));
    const draft=source.slice(0,from)+insert+source.slice(to);
    if(columns)return commitNativeContainerDraft(state,tr,left,first.paragraph,change,offset);
    if(left.composition){
      if(left.file!==right.file)return null;
      const drafts=projectDocument.changes(tr.doc.toJSON());
      if((environment||mixed)&&drafts?.get(left.file.id)!==draft)
        return dispatchNativeProjectChange(state,tr,left.project,new Map([[left.file.id,draft]]))
          ?{source:draft,offset,path:first.paragraph.filePath}:null;
      if(drafts?.get(left.file.id)!==draft)return null;
      for(const [id,value] of drafts)if(id!==left.file.id&&value!==left.project.file(id).draft)return null;
      editor.view.dispatch(closeHistory(tr));
      return editor.state.doc===state.doc?null:{source:draft,offset,path:first.paragraph.filePath};
    }
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    if(mixed){
      const before=projection?.blocks.find(block=>block.index===left.range.match.index&&block.count===1);
      const after=projection?.blocks.find(block=>block.index===right.range.match.index&&block.count===1);
      if(!before||!after||before.from>from||after.to<to)return null;
      const revised=importBlocks(draft.slice(before.from,after.to+draft.length-source.length));
      if(revised.length!==1||!state.schema.nodeFromJSON(revised[0]).eq(tr.doc.child(before.index)))return null;
    }
    if(theorem){
      const patches=richSourceChanges(projection,tr.doc.toJSON());
      if(!projected||patches?.length!==1||
         source.slice(0,patches[0].from)+patches[0].insert+source.slice(patches[0].to)!==draft)return null;
    }else if(!environment&&!projected?.blocks.some(block=>block.index===left.range.match.index&&block.editable&&block.from<=from&&block.to>=from))return null;
    if(!projected)return null;
    return dispatchNativeParagraphChange(state,tr,source,draft,change,projected)
      ?{source:draft,offset,path:first.paragraph.filePath}:null;
  },
  commitNewMath:(first,last,text,display,numbering)=>{
    if(!canBeginProseFormula(first,last,display))return null;
    const prepared=newNativeMath(text,display,numbering);
    if(!prepared)return null;
    const {paragraph}=first;
    if(projectDocument.composition&&!projectDocument.rebase(currentNativeProjectComposition(),editor.getJSON()))return null;
    const target=nativeProsePosition(paragraph,first.local,last.local);
    if(!target)return null;
    const {state}=editor;
    const {range}=target;
    const {node:math,open,close,initial}=prepared;
    const tr=state.tr;
    let prefix=open,suffix=close;
    if(display){
      const head=first.local===0;
      const eol=paragraph.source.includes('\r\n')?'\r\n':'\n';
      if(open==='\\['&&close==='\\]'){
        const before=paragraph.source.slice(0,first.docOffset),after=paragraph.source.slice(last.docOffset);
        const lead=head||/(?:\r\n|\r|\n)$/.test(before)?'':eol;
        let existing=0;
        for(let at=0;at<after.length;){
          if(after.startsWith('\r\n',at)){existing++;at+=2;}
          else if(after[at]==='\n'||after[at]==='\r'){existing++;at++;}
          else break;
        }
        prefix=lead+open+eol;
        suffix=eol+close+eol.repeat(Math.max(0,2-existing));
      }else{
        prefix=(head?'':eol+eol)+open;
        suffix=close+(head?eol+eol:'');
      }
      const at=head?range.match.offset:range.match.offset+range.match.node.nodeSize;
      tr.insert(at,math);
      tr.setSelection(NodeSelection.create(tr.doc,at));
    }else{
      tr.replaceWith(range.from,range.to,math);
      tr.setSelection(TextSelection.create(tr.doc,range.from+1));
    }
    let change={from:first.docOffset,to:last.docOffset,insert:prefix+text+suffix};
    let draft=paragraph.source.slice(0,change.from)+change.insert+paragraph.source.slice(change.to);
    let offset=change.from+prefix.length+initial;
    const result={source:draft,offset,path:paragraph.filePath};
    const {composition,project,file}=target,rootId=composition?.rootId;
    const root=composition&&rootId!==file.id?project.file(rootId).draft:paragraph.source;
    const dependency=nativePackagePatch(root,text);
    if(dependency===false)return null;
    if(dependency&&composition){
      const drafts=new Map([[file.id,draft]]),prior=drafts.get(rootId)??root;
      const updated=prior.slice(0,dependency.from)+dependency.insert+prior.slice(dependency.to);
      drafts.set(rootId,updated);
      if(rootId===file.id){result.source=updated;result.offset+=dependency.delta;}
      return dispatchNativeProjectChange(state,tr,project,drafts)?result:null;
    }
    if(target.composition){
      const drafts=projectDocument.changes(tr.doc.toJSON());
      if(drafts?.get(target.file.id)!==draft)return null;
      for(const [id,value] of drafts)if(id!==target.file.id&&value!==target.project.file(id).draft)return null;
      editor.view.dispatch(closeHistory(tr));
      return editor.state.doc===state.doc?null:result;
    }
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    if(!projected)return null;
    if(display){
      if(!projected.blocks.some(block=>block.editable&&block.from<=offset&&block.to>=offset))return null;
    }else{
      const owner=projection?.blocks.find(block=>block.index===range.match.index&&block.count===1&&
        block.from<=change.from&&block.to>=change.to);
      if(!owner)return null;
      const [updated,...rest]=importBlocks(draft.slice(owner.from,owner.to+draft.length-paragraph.source.length));
      if(!updated||rest.length||!state.schema.nodeFromJSON(updated).eq(tr.doc.child(owner.index)))return null;
    }
    let verifiedProjection=projected;
    if(dependency){
      draft=draft.slice(0,dependency.from)+dependency.insert+draft.slice(dependency.to);
      [change]=textPatch(paragraph.source,draft);
      offset+=dependency.delta;
      verifiedProjection=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    }
    return verifiedProjection&&dispatchNativeParagraphChange(state,tr,paragraph.source,draft,change,verifiedProjection)
      ?{...result,source:draft,offset}:null;
  },
  commitAfterFormulaText:(formula,text)=>{
    if(!text.trim()||/[\r\n]/.test(text))return null;
    const target=nativeFormulaPosition(formula);
    if(!target?.node)return null;
    const {state}=editor,{position,node,project,composition,file}=target;
    const {source,outerTo16:from}=formula;
    const fragment=projectFileKind==='tex',document=parseDocument(source,{fragment});
    if(!document)return null;
    const next=position+node.nodeSize,encoded=serialize({type:'text',text});
    let insert=encoded,caret=next+text.length;
    const tr=state.tr;
    if(formula.kind==='inlineMath')tr.insertText(text,next);
    else {
      const parent=state.doc.resolve(position).parent.type.name;
      if(parent!=='doc'&&parent!=='projectRegion')return null;
      const following=state.doc.nodeAt(next);
      if(following?.type.name==='paragraph'&&!following.content.size)tr.insertText(text,next+1);
      else tr.insert(next,state.schema.nodes.paragraph.create(null,state.schema.text(text)));
      caret++;
      insert=document.eol+document.eol+encoded;
    }
    tr.setSelection(TextSelection.create(tr.doc,caret));
    const draft=source.slice(0,from)+insert+source.slice(from);
    const offset=from+insert.length,path=formula.filePath;
    const candidate=projectMixedDocument(draft,{fragment,filePath:path,splitIncludes:Boolean(composition)})?.paragraphs.find(paragraph=>
      offset>=paragraph.from16&&offset<=paragraph.from16+paragraph.text.length);
    if(!candidate)return null;
    if(composition){
      const updates=projectDocument.changes(tr.doc.toJSON());
      if(updates?.get(file.id)!==draft)return null;
      for(const [id,value] of updates)if(id!==file.id&&value!==project.file(id).draft)return null;
      editor.view.dispatch(closeHistory(tr));
      return editor.state.doc!==state.doc?{source:draft,offset,path}:null;
    }
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment});
    const local=offset-candidate.from16;
    const projectedCaret=nativeEditorRange({doc:tr.doc,projection:projected,paragraph:candidate,from:local,to:local});
    if(projectedCaret?.from!==caret)return null;
    const change={from,to:from,insert};
    return projected&&dispatchNativeParagraphChange(state,tr,source,draft,change,projected)?{source:draft,offset,path}:null;
  },
  focusMathSlot:async(anchor,head,isCurrent,beforeFocus)=>{
    const project=projectExplorer?.model;
    const formula=head.formula;
    if(anchor.formula.filePath!==formula.filePath)return;
    const file=project?.files.get(formula.filePath);
    if(project&&(!file||file.draft!==formula.source))return;
    if(!sourceView.hidden){
      if(project&&project.activeFileId!==file.id){
        await projectExplorer.openFile(file.id);
        if(projectExplorer.model!==project||project.activeFileId!==file.id)return;
      }
      if(!isCurrent()||sourceView.hidden||sourceView.value!==formula.source)return;
      sourceView.select(anchor.position,head.position);
      return true;
    }
    if(!projectDocument.composition&&((project&&project.activeFileId!==file.id)||source()!==formula.source))return;
    if(anchor.formula!==formula)return;
    const fields=[...paper.querySelectorAll(formula.kind==='displayMath'?'.math-display math-field':'.math-inline math-field')]
      .filter(field=>!projectDocument.composition||field.closest('[data-project-region]')?.dataset.filePath===formula.filePath);
    const field=fields[formula.ordinal];
    if(fields.length!==formula.count||!matchesRichFormula(field,formula))return;
    const model=field._mathfield?.model;
    const from=model&&richSlotPosition(model,formula.math.atoms,anchor.owner,anchor.hit);
    const to=anchor===head?from:model&&richSlotPosition(model,formula.math.atoms,head.owner,head.hit);
    if(from==null||to==null||!isCurrent())return;
    beforeFocus?.();
    focusMathKeyboard(field);
    if(from===to)field.position=from;
    else field.selection={ranges:[[Math.min(from,to),Math.max(from,to)]],direction:from<to?'forward':'backward'};
    return {field};
  },
  commitMath:({formula,patch,text,structure,needsAmsmath,cursor})=>{
    if(!text||text===formula.math.source)return false;
    const target=nativeFormulaPosition(formula);
    if(!target?.node)return false;
    const {position,node,type,project,composition,file}=target;
    const from=formula.from16+patch.from,to=formula.from16+patch.to;
    const expected=formula.source.slice(0,from)+patch.insert+formula.source.slice(to);
    let latex=text,detachedLabel=false;
    const environment=type==='mathBlock'&&displayEnvironment(formula.math.source);
    if(node.attrs.latex!==formula.math.source){
      if(type!=='mathBlock'||node.attrs.delimiter!=='equation'||!node.attrs.label)return false;
      const [original]=importBlocks(formula.source.slice(formula.outerFrom16,formula.outerTo16));
      const [revised]=importBlocks(expected.slice(formula.outerFrom16,formula.outerTo16+patch.insert.length-(to-from)));
      if(original?.type!=='mathBlock'||original.attrs.latex!==node.attrs.latex||original.attrs.label!==node.attrs.label||
        revised?.type!=='mathBlock'||revised.attrs.label!==node.attrs.label)return false;
      latex=revised.attrs.latex;detachedLabel=true;
    }
    const transaction=editor.state.tr.setNodeMarkup(position,undefined,{...node.attrs,latex});
    if(structure)closeHistory(transaction);
    const finish=()=>{
      if(structure==='displayStyle')editor.view.dispatch(closeHistory(editor.state.tr));
      return true;
    };
    if(needsAmsmath){
      const doc=!composition&&parseDocument(formula.source);
      if(!doc||!Number.isInteger(cursor))return false;
      const at=doc.start.lastIndexOf('\\begin{document}');
      if(at<0||from<doc.start.length)return false;
      const packageLine='\\usepackage{amsmath}'+doc.eol;
      const preamble=doc.start.slice(0,at)+packageLine+doc.start.slice(at);
      const draft=expected.slice(0,at)+packageLine+expected.slice(at);
      transaction.setDocAttribute('layoutPreamble',preamble);
      const projected=sourceProjection(draft,transaction.doc.toJSON());
      if(!projected)return false;
      const change={from:at,to,insert:packageLine+formula.source.slice(at,from)+patch.insert};
      return dispatchNativeParagraphChange(editor.state,transaction,formula.source,draft,change,projected)
        ?{source:draft,path:formula.filePath,offset:cursor+packageLine.length}:false;
    }
    if((detachedLabel||environment)&&!composition){
      if(environment){
        const revised=importBlocks(expected.slice(formula.outerFrom16,formula.outerTo16+patch.insert.length-(to-from)));
        if(revised.length!==1||revised[0].type!=='mathBlock'||revised[0].attrs.latex!==latex||
            displayEnvironment(latex)!==environment)return false;
      }
      const projected=sourceProjection(expected,transaction.doc.toJSON(),{fragment:projectFileKind==='tex'});
      return Boolean(projected&&dispatchNativeParagraphChange(editor.state,transaction,formula.source,expected,
        {from,to,insert:patch.insert},projected)&&finish());
    }
    if(composition){
      const drafts=projectDocument.changes(transaction.doc.toJSON());
      if(drafts?.get(file.id)!==expected)return false;
      for(const [id,draft] of drafts)if(id!==file.id&&draft!==project.file(id).draft)return false;
    }else if(project){
      const changes=standaloneMathChanges(projection,transaction.doc.toJSON());
      if(!changes?.length||changes.reduceRight((source,change)=>
        source.slice(0,change.from)+change.insert+source.slice(change.to),formula.source)!==expected)return false;
    }
    editor.view.dispatch(transaction);
    return editor.state.doc.nodeAt(position)?.attrs.latex===latex&&finish();
  },
  commitText:({paragraph,patch,text})=>{
    if((!text&&!paragraph.tableCell)||text===paragraph.text)return false;
    const position=nativeProsePosition(paragraph,patch.from,patch.to);
    if(!position)return false;
    const {range,project,composition,file}=position;
    const {from:start,to:end,match,endpoints,marks}=range;
    const stored=editor.state.storedMarks;
    if(stored?.length&&stored.every(mark=>nativeTypingMarks.has(mark.type.name))&&
       patch.insert&&start===end&&editor.state.selection.from===start&&!marks?.length&&
       !paragraph.container&&!paragraph.tableCell&&!paragraph.heading&&!paragraph.wrapped)
      return commitNativeMarkedText(paragraph,patch,position,stored);
    const tr=editor.state.tr;
    if(end>start)tr.delete(start,end);
    if(patch.insert)tr.insert(start,editor.schema.text(patch.insert,marks));
    tr.setSelection(TextSelection.create(tr.doc,start+patch.insert.length));
    const inlineBoundary=endpoints.start!==endpoints.end&&paragraph.parts
      .slice(endpoints.start.partIndex+1,endpoints.end.partIndex).some(part=>part.kind!=='math');
    if((paragraph.wrapped||inlineBoundary||endpoints.start.kind==='caret'||
      endpoints.start!==endpoints.end&&paragraph.parts.some(part=>part.marks?.length))&&
      !paragraph.container&&!paragraph.tableCell&&!paragraph.heading){
      const {state}=editor,{source}=paragraph;
      const change={from:paragraph.from16+patch.from,to:paragraph.from16+patch.to,insert:patch.latex??patch.insert};
      const draft=source.slice(0,change.from)+change.insert+source.slice(change.to);
      if(composition)return dispatchNativeProjectChange(state,tr,project,new Map([[file.id,draft]]));
      return dispatchVerifiedNativeProse(state,tr,source,draft,change,match.index);
    }
    if(composition){
      const from=paragraph.from16+patch.from,to=paragraph.from16+patch.to;
      const expected=file.draft.slice(0,from)+(patch.latex??patch.insert)+file.draft.slice(to);
      const drafts=projectDocument.changes(tr.doc.toJSON());
      if(drafts?.get(file.id)!==expected)return false;
      for(const [id,draft] of drafts)if(id!==file.id&&draft!==project.file(id).draft)return false;
    }
    if(!composition&&(paragraph.tableCell||paragraph.container)){
      const patchList=standaloneMathChanges(projection,tr.doc.toJSON());
      const from=paragraph.from16+patch.from,to=paragraph.from16+patch.to;
      const expected=paragraph.source.slice(0,from)+patch.insert+paragraph.source.slice(to);
      if(!patchList?.length||patchList.reduceRight((source,change)=>
        source.slice(0,change.from)+change.insert+source.slice(change.to),paragraph.source)!==expected)return false;
    }else if(!composition&&(patch.latex||endpoints.start!==endpoints.end||
        paragraph.parts.some(part=>part.marks?.length||part.offsets))){
      const from=paragraph.from16+patch.from,to=paragraph.from16+patch.to;
      const expected=paragraph.source.slice(0,from)+(patch.latex??patch.insert)+paragraph.source.slice(to);
      const draft=standaloneParagraphDraft(importedSource,projection,importedSnapshot,
        editor.state.doc.toJSON(),tr.doc.toJSON(),match.index);
      if(draft?.draft!==expected)return false;
    }
    if(endpoints.start!==endpoints.end)closeHistory(tr);
    const before=editor.state.doc;
    editor.view.dispatch(tr);
    return editor.state.doc!==before;
  },
  commitTextLines:(first,last,text)=>{
    if(first?.kind!=='text'||first.paragraph!==last?.paragraph)return null;
    const {paragraph}=first;
    if(paragraph.heading||paragraph.tableCell||paragraph.container||
      paragraph.parts.some(part=>part.kind==='math'||part.marks?.length))return null;
    const lines=text.split(/\r\n|\r|\n/);
    if(lines.some(line=>!line||line!==line.trim()))return null;
    if(projectDocument.composition&&!projectDocument.rebase(currentNativeProjectComposition(),editor.getJSON()))return null;
    const target=nativeProsePosition(paragraph,first.local,last.local);
    if(!target||target.range.endpoints.start!==target.range.endpoints.end)return null;
    const {state}=editor,hardBreak=editor.schema.nodes.hardBreak;
    const content=lines.flatMap((line,index)=>index?[hardBreak.create(),editor.schema.text(line)]:[editor.schema.text(line)]);
    const {from:start,to:end,match}=target.range;
    const tr=state.tr.replaceWith(start,end,content);
    tr.setSelection(TextSelection.create(tr.doc,start+lines.join('').length+lines.length-1));
    const from=first.docOffset,to=last.docOffset,source=paragraph.source;
    const eol=source.includes('\r\n')?'\r\n':'\n';
    const insert=lines.map(line=>serialize({type:'text',text:line})).join(serialize({type:'hardBreak'}).replace('\n',eol));
    const draft=source.slice(0,from)+insert+source.slice(to),offset=from+insert.length;
    const candidate=projectTextDocument(draft,{fragment:projectFileKind==='tex',filePath:paragraph.filePath})
      ?.paragraphs.find(next=>next.from16===paragraph.from16);
    if(!candidate)return null;
    const local=offset-candidate.from16;
    if(!candidate.runs.some(run=>local>=run.from16&&local<=run.to16))return null;
    if(target.composition){
      const drafts=projectDocument.changes(tr.doc.toJSON());
      if(drafts?.get(target.file.id)!==draft)return null;
      for(const [id,value] of drafts)if(id!==target.file.id&&value!==target.project.file(id).draft)return null;
      editor.view.dispatch(closeHistory(tr));
      return editor.state.doc===state.doc?null:{source:draft,offset,path:paragraph.filePath};
    }
    const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
    const selection=nativeEditorRange({doc:tr.doc,projection:projected,paragraph:candidate,from:local,to:local});
    if(!projected||selection?.match.index!==match.index||selection.from!==tr.selection.from)return null;
    return dispatchNativeParagraphChange(state,tr,source,draft,{from,to,insert},projected)
      ?{source:draft,offset,path:paragraph.filePath}:null;
  },
  commitProjectRange:edits=>{
    const {state}=editor,project=projectExplorer?.model,composition=projectDocument.composition;
    if(!project||!composition||edits.length<2)return false;
    const mapped=edits.map(edit=>{
      if(edit.table){
        const target=nativeWholeTablePosition(edit.table);
        if(!target?.file)return null;
        const {position,node}=target;
        return {...edit,...target,range:{from:position,to:position+node.nodeSize},
          change:{from:edit.table.from16,to:edit.table.to16,insert:''}};
      }
      if(edit.formula){
        const {formula,patch}=edit;
        const target=nativeFormulaPosition(formula);
        if(!target?.file||target.type!=='mathBlock'||target.node.attrs.labelSource)return null;
        const {position,node}=target;
        return {...edit,...target,range:{from:position,to:position+node.nodeSize},
          change:{from:formula.outerFrom16,to:formula.outerTo16,insert:patch.insert}};
      }
      const target=nativeProsePosition(edit.paragraph,edit.patch.from,edit.patch.to);
      const {paragraph,patch}=edit;
      return target?.file?{...edit,...target,change:{from:paragraph.from16+patch.from,
        to:paragraph.from16+patch.to,insert:patch.latex??patch.insert}}:null;
    });
    if(mapped.some(edit=>!edit))return false;
    const first=mapped[0];
    const positions=mapped.map(edit=>state.doc.resolve(edit.range.from));
    if(positions.some((position,index)=>{
      const {formula,paragraph,table,range}=mapped[index];
      if(!position.depth||position.node(1).type.name!=='projectRegion')return true;
      if(!paragraph?.container)return position.depth!==(formula||table?1:2);
      return position.depth<3||position.node(2).type.name!==paragraph.container.type||!range.match.sourceBlock;
    }))return false;
    const firstRegion=positions[0].index(0),lastRegion=positions.at(-1).index(0);
    const leafPositions=mapped.map(({formula,table,range})=>formula||table?range.from:range.match.offset);
    const expectedNodes=[],containers=new Set(['projectRegion','theoremBlock','blockquote',
      'orderedList','bulletList','listItem','descriptionList','descriptionItem','multiColumn']);
    state.doc.nodesBetween(leafPositions[0],leafPositions.at(-1)+1,(node,position,parent,index)=>{
      if(node.type.name==='projectRegion'&&index>firstRegion&&index<lastRegion&&
         node.childCount===1&&node.firstChild.type.name==='paragraph'&&!node.firstChild.content.size){
        const region=composition.regions[index],source=region&&composition.sources.get(region.id);
        if(typeof source==='string'&&!source.slice(region.from,region.to).trim())return false;
      }
      if(containers.has(node.type.name))return true;
      expectedNodes.push(position);
      return false;
    });
    if(expectedNodes.length!==leafPositions.length||leafPositions.some((position,index)=>position!==expectedNodes[index]))return false;
    const tr=state.tr;
    const patches=new Map(),environments=new Map();
    for(let index=mapped.length-1;index>=0;index--){
      const {file,range,patch,change,paragraph}=mapped[index];
      if(range.to>range.from)tr.delete(range.from,range.to);
      if(patch.insert)tr.insert(range.from,editor.schema.text(patch.insert,range.marks));
      if(paragraph?.container?.type==='blockquote'){
        const position=positions[index].before(2);
        if(!environments.has(position))environments.set(position,{paragraph,sourceBlock:range.match.sourceBlock,changes:[]});
        environments.get(position).changes.push(change);
      }
      if(!patches.has(file.id))patches.set(file.id,[]);
      patches.get(file.id).push(change);
    }
    for(const [position,{paragraph,sourceBlock,changes}] of environments){
      if(!refreshNativeTextEnvironmentChanges(tr,tr.mapping.map(position),sourceBlock,paragraph.source,changes))return false;
    }
    tr.setSelection(TextSelection.create(tr.doc,first.range.from+first.patch.insert.length));
    const drafts=projectDocument.changes(tr.doc.toJSON());
    const expected=new Map([...patches].map(([id,changes])=>[id,changes.sort((a,b)=>b.from-a.from)
      .reduce((draft,change)=>draft.slice(0,change.from)+change.insert+draft.slice(change.to),project.file(id).draft)]));
    if(mapped.some(edit=>edit.formula||edit.table||edit.paragraph.container||edit.paragraph.heading))
      return dispatchNativeProjectChange(state,tr,project,expected);
    if(!drafts||[...expected].some(([id,value])=>drafts.get(id)!==value))return false;
    for(const [id,draft] of drafts)if(draft!==(expected.get(id)??project.file(id).draft))return false;
    editor.view.dispatch(closeHistory(tr));
    return editor.state.doc!==state.doc;
  },
  history:command=>{command==='redo'?redoDocument():undoDocument();},
  onEnvironmentChange:()=>{updateEnvironment();documentStatus.schedule();},
  onStatusChange:(error,pending)=>{documentStatus.compileStatus(error,pending);documentStatus.schedule();},
  onCompileDiagnostics:sourceView.setCompileDiagnostics,
  onPageFrame:()=>documentStatus.schedule(),
  onSourceProof:()=>typesetPagination?.refresh(),
  showTextCommands:(field,draft)=>showCommands(field,draft??'text'),
});
editor.on('update',({transaction})=>nativeTexPreview.refresh(transaction));
onAssetsChanged(()=>{nativeTexPreview.refresh();sourceView.updatePackageProblems();});
const compositionController=createCompositionController({
  explorer:()=>projectExplorer,fileKind:()=>projectFileKind,session:projectDocument,
  engine:()=>activeEngine,
  nativeWorkspace:nativeOnlyAcceptance,
  sourceHidden:()=>sourceView.hidden,composing:()=>editor.view.composing||sourceView.composing,
  read:()=>sourceView.hidden?source():sourceView.value,report:text=>sourceView.error(text),ask:askText,
  present(composed){
    syncApplying=true;
    try{
      mountDocumentFormulas(editor,()=>editor.chain().setMeta('addToHistory',false)
        .setContent({type:'doc',attrs:editor.state.doc.attrs,content:composed.content}).run());
      projectDocument.hydrate(composed,editor.getJSON());
      refreshReferences(paper,editor);documentOutline.relocalize();
    }finally{syncApplying=false;}
    // The composition is hydrated after setContent; force one layout pass so
    // the project presentation sees the new regions and renders their badges.
    requestAnimationFrame(()=>typesetPagination?.refresh());
  },
  replace(before,after,show,owner){
    if(owner!==projectExplorer.model.activeFileId){
      if(sourceView.hidden){const root=projectExplorer.model.file(projectExplorer.model.activeFileId).draft;projectDocument.clear();load(root,false);sourceView.reset(root);show();}
      return;
    }
    if(!sourceView.hidden){sourceView.applyChanges([{from:0,to:before.length,insert:after}]);sourceView.flush();return;}
    projectDocument.clear();load(after,false);sourceView.reset(after);
    const checkpoint={before,after,afterDoc:editor.state.doc,afterPreamble:documentParts.start};
    sourceModeCommits.push(checkpoint);sourceModeRedos=[];
syncUndoButtons();
    show();checkpoint.afterDoc=editor.state.doc;
  },
});
function showProjectComposition(){return compositionController.show();}
function editIncludeSource(transform,owner){return compositionController.edit(transform,owner);}
function requestProjectInclude(command){return compositionController.request(command);}
function appendInclude(id,beforePath,command){return compositionController.append(id,beforePath,command);}
function nativeSourceBlockAt(position){
  if(!sourceView.hidden)return null;
  const {doc}=editor.state;
  const resolved=doc.resolve(position),composition=projectDocument.composition;
  const region=composition?.regions[resolved.index(0)];
  if(composition&&(!region||resolved.depth!==1)||!composition&&resolved.depth!==0)return null;
  const projected=region?.projection??projection,index=resolved.index(region?1:0);
  const block=projected?.blocks.find(entry=>entry.index===index&&entry.count===1);
  if(!block)return null;
  const project=projectExplorer?.model;
  const path=region?.path??project?.file(project.activeFileId)?.path;
  const text=region?composition.sources.get(region.id):projected.text;
  const base=region?.from??0;
  const trail=region?doc.child(resolved.index(0)).attrs.trail:undefined;
  return {raw:block.raw,path,trail,source:text,from:base+block.from,to:base+block.to};
}
function revealCaptionMatch(match,{focus=true}={}){
  if(!sourceView.hidden)return false;
  const {caption}=match;
  const dom=editor.view.nodeDOM(caption.position);
  if(!dom)return false;
  if(caption.kind==='table'){
    let candidate=dom.previousElementSibling;
    while(candidate&&!candidate.matches?.('.table-caption-widget'))candidate=candidate.previousElementSibling;
    const text=candidate?.querySelector('.table-caption-text');
    if(text){
      text.classList.add('find-caption-current');
      setTimeout(()=>text.classList.remove('find-caption-current'),1200);
      text.scrollIntoView({block:'center',inline:'nearest'});
      return true;
    }
    scrollDocumentMatch({from:caption.position});
    return true;
  }
  const selector=caption.kind==='subfigures'
    ? ':scope > .document-subfigures-caption .document-caption-text'
    : ':scope > figcaption .document-caption-text';
  const target=dom.querySelector(selector)??dom.querySelector('.document-caption-text');
  if(!target)return false;
  if(focus){
    target.focus();
    const text=target.textContent??'';
    const start=Math.max(0,Math.min(text.length,caption.index));
    const end=Math.min(text.length,start+match.text.length);
    const node=target.firstChild;
    if(node?.nodeType===3){
      const range=document.createRange();
      range.setStart(node,start);
      range.setEnd(node,end);
      const selection=window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }
  target.classList.add('find-caption-current');
  setTimeout(()=>target.classList.remove('find-caption-current'),1200);
  target.scrollIntoView({block:'center',inline:'nearest'});
  return true;
}
function revealNativeSearchResult({from,to}){
  const paragraphs=nativeTexPreview?.nativeParagraphs?.();
  if(!paragraphs?.length)return false;
  const {doc}=editor.state,start=doc.resolve(from),end=doc.resolve(to),depth=projectDocument.composition?2:1;
  if(start.depth<depth||start.parent!==end.parent)return false;
  const address=nativeSourceBlockAt(start.before(depth));
  if(!address)return false;
  for(const paragraph of paragraphs){
    if(paragraph.filePath!==address.path||paragraph.source!==address.source||
      paragraph.from16<address.from||paragraph.from16>=address.to||!paragraph.runs.length)continue;
    const first=paragraph.runs[0].from16;
    const target=nativeProsePosition(paragraph,first,first)?.range.match;
    // Nested list/table prose has a deeper editor position than the top-level
    // block address; match by containment instead of an exact offset.
    if(!target||from<target.offset||from>target.offset+target.node.nodeSize)continue;
    const begin=sourceOffsetAtEditorPosition(paragraph,target,from),finish=sourceOffsetAtEditorPosition(paragraph,target,to);
    if(begin!==null&&finish!==null)return nativeTexPreview.navigate({...address,range:true,from:begin,to:finish});
  }
  return false;
}
function scrollDocumentMatch({from}){
  if(!sourceView.hidden)return false;
  const viewport=paperScrollPane,style=getComputedStyle(viewport);
  if(style.overflowY==='clip'||style.overflowY==='hidden'||style.visibility==='hidden')return false;
  const coords=editor.view.coordsAtPos(from);
  if(!coords)return false;
  const box=viewport.getBoundingClientRect(),top=box.top+paperScrollTop(),bottom=box.bottom-8;
  if(coords.top<top)viewport.scrollTop+=coords.top-top;
  else if(coords.bottom>bottom)viewport.scrollTop+=coords.bottom-bottom;
  return true;
}
function navigateNativeReference(reference){
  const project=projectExplorer?.model,file=project?.files.get(reference.filePath);
  if((file?.draft??source())!==reference.source)return false;
  const target=collectReferenceLabels(editor.state.doc).find(label=>label.key===reference.key);
  if(!target||target.ambiguous||!['heading','equation'].includes(target.kind))return false;
  const address=nativeSourceBlockAt(target.position);
  if(!address)return false;
  const heading=target.kind==='heading'?headingAt(address.raw.trimStart())?.name:undefined;
  return nativeTexPreview.navigate({...address,heading});
}
documentOutline.panel.addEventListener('lineae-outline-navigate',event=>{
  const {position}=event.detail;
  if(editor.state.doc.nodeAt(position)?.type.name!=='heading')return;
  const address=nativeSourceBlockAt(position),heading=address&&headingAt(address.raw.trimStart());
  if(heading&&nativeTexPreview.navigate?.({...address,heading:heading.name}))
    event.preventDefault();
});
documentOutline.panel.addEventListener('lineae-outline-file-navigate',event=>{
  if(!sourceView.hidden)return;
  const {position}=event.detail,{doc}=editor.state;
  const node=doc.nodeAt(position),composition=projectDocument.composition;
  if(!composition||node?.type.name!=='projectRegion')return;
  const region=composition.regions[doc.resolve(position).index(0)];
  if(!region||region.path!==node.attrs.path)return;
  if(nativeTexPreview.navigate?.({path:region.path,trail:node.attrs.trail,
    source:composition.sources.get(region.id),from:region.from,to:region.to}))event.preventDefault();
});
installProjectNavigation({outline:documentOutline.panel,paper,sourceView,editor,getProjection:()=>projection,appendInclude,editIncludeSource});
const projectWorkspace=new ProjectWorkspaceState();
let standaloneSession;
let suspendedPaperInert;
const projectFileView=installProjectFileView({
  onChange() {
    if (projectFileView.kind) {
      suspendedPaperInert ??= paperScrollPane.inert;
      paperScrollPane.inert = true;
    } else if (suspendedPaperInert!==undefined) {
      paperScrollPane.inert = suspendedPaperInert;
      suspendedPaperInert = undefined;
    }
    document.body.classList.toggle('project-file-view-open',Boolean(projectFileView.kind));
    updateSourceButton();
  },
  onClose:()=>projectExplorer.dismissPreview(true),
});
projectExplorer = installProjectExplorer({footer, problemsDock:sourceView.problemsDock, filePanel:document.querySelector('header .tools'), fileView:projectFileView, sessions:{
  focusDocument:()=>sourceView.hidden ? editor.commands.focus() : sourceView.focus(),
  engineChanged:()=>{scheduleEngine();scheduleDesktopTitle();},
  prepareSave:prepareExplicitSave,
  hideFind:()=>{documentFind.hide();sourceView.hideFind();},
  outline:documentOutline,preferences:()=>config.value,
  sidebarChanged:(key,open)=>config.updateInterface({sidebar:{[key]:open}}),
  editIncludes:editIncludeSource,citations:()=>bibliographyManager.show(),
  saveFileIds:()=>projectDocument.composition?.regions.map(region=>region.id),
  refreshComposition(){
    if(!sourceView.hidden||projectFileKind!=='tex')return;
    const project=projectExplorer.model;
    if(!projectDocument.composition)return showProjectComposition();
    if(projectDocument.current(project))return;
    const {transaction,composition,issues}=projectDocument.refresh(project,editor.state);
    if(issues){
      // Never leave a removed child on screen as though it were editable.
      const root=project.file(project.activeFileId).draft;
      projectDocument.clear();load(root,false);sourceView.reset(root);
      sourceView.error(issues.join('; '));return;
    }
    syncApplying=true;
    try{
      if(transaction.docChanged)mountDocumentFormulas(editor,()=>editor.view.dispatch(transaction));
      projectDocument.hydrate(composition,editor.getJSON());
      refreshReferences(paper,editor);documentOutline.relocalize();
    }finally{syncApplying=false;}
    requestAnimationFrame(()=>typesetPagination?.refresh());
  },
  includeFile:appendInclude,
  ensureIdle() {
    if (editor.view.composing || sourceView.composing || (inlineBlockEditor && !inlineBlockEditor.apply()))
      throw new Error(t('请先完成当前编辑','Finish the current edit first'));
  },
  text:() => sourceView.hidden ? source() : sourceView.value,
  capture:text => {
    if(sourceView.hidden && sourceView.value!==text)sourceView.reset(text);
    return {...sourceView.captureSession(),split:sourceView.split,sourceVisible:!sourceView.hidden,
      richSelection:{anchor:editor.state.selection.anchor,head:editor.state.selection.head},
      ...captureRichSession(editor,projectDocument.composition,text),
      modeHistory:copyModeHistory(sourceModeEntry,sourceModeCommits,sourceModeRedos)};
  },
  focusNewFile(file){
    if(sourceView.hidden){editor.view.dispatch(editor.state.tr.setSelection(Selection.atStart(editor.state.doc)));editor.commands.focus();}
    else {const parsed=parseDocument(file.draft,{fragment:true});const offset=parsed?.start.length??0;sourceView.select(offset,offset);}
  },
  applyChanges:changes => sourceView.applyChanges(changes),
  canOpen:()=>!replacingDocument&&canLeaveDocument(),
  saveChanges:saveChangesDialog,
  clearFileConflict,
  reportSaveConflict,
  saveProjectCopy,
  approveOpen:newOrOpen => draftIsSaved(currentDocumentText()) || confirm(newOrOpen
    ? t('保留当前单文件草稿并新建或打开工程？','Keep the current single-file draft and create or open a project?')
    : t('保留当前单文件草稿并打开工程？','Keep the current single-file draft and open a project?')),
  begin() {
    leaveSharedDocument();
    nativeTexPreview?.documentChanged();
    projectWorkspace.select('body');
    if (!standaloneSession) standaloneSession = {
      text:sourceView.hidden?source():sourceView.value, filename, fileHandle, savedSource, hasSavedFile,
      sourceVisible:!sourceView.hidden, sourceSession:sourceView.captureSession(), split:sourceView.split,
      richState:captureStandaloneState(),sourceModeState,modeHistory:copyModeHistory(sourceModeEntry,sourceModeCommits,sourceModeRedos),
    };
  },
  open(file) {
    clearFileConflict();
    documentGeneration++;
    projectFileKind = file.kind;
    returnedDraft = undefined; syncPending = false;
    filename = file.path; fileHandle = null; savedSource = file.saved;
    const session=file.session,sourceVisible=projectWorkspace.modeFor(file.kind)!=='body';
    const history=readModeHistory(session?.modeHistory);
    sourceModeEntry=history.entry;sourceModeCommits=history.commits;sourceModeRedos=history.redos;
    if(file.kind==='tex'){
      load(file.draft,false);
      if(restoreRichSession(editor,session,file,projectExplorer.model,projectDocument)){
        importedSnapshot=JSON.stringify(editor.getJSON());refreshReferences(paper,editor);syncTableAttributes();
      }
      projection=sourceProjection(file.draft,editor.getJSON(),{fragment:true});
    }
    if(sourceVisible){
      if(sourceView.hidden)sourceView.open(file.draft);
      sourceView.restoreSession(session,file.draft);
      sourceView.setSplit(projectWorkspace.modeFor(file.kind)==='split');
      sourceView.focus();
    }else{
      sourceView.close();sourceView.restoreSession(session,file.draft);editor.commands.focus();
    }
    if (file.kind === 'tex' && session?.richSelection && !session.richState) {
      const {anchor,head} = session.richSelection, max = editor.state.doc.content.size;
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(editor.state.doc.resolve(Math.min(anchor,max)),editor.state.doc.resolve(Math.min(head,max)))));
    }
    if (file.kind === 'bib') sourceView.setSplit(false);
    updateSourceButton();
    showProjectComposition();
    nativeTexPreview?.refresh();

  },
  opened(adapter) {
    setProjectAssets(projectExplorer?.model ?? null);
    if (adapter?.handle) rememberProject(adapter.handle.name ?? 'Project', adapter.handle, adapter.root);
    startPage?.finish();
    updateFileTools();
  },
  saved(text) { savedSource = text; sourceView.refresh(); },
  changed() { nativeTexPreview?.refresh();sourceView.updatePackageProblems(); },
  error:reportFileError,
  end() {
    setProjectAssets(null);
    clearFileConflict();
    nativeTexPreview?.documentChanged();
    documentGeneration++;
    projectDocument.composition=null;
    projectFileKind = undefined; returnedDraft = undefined;
    projectWorkspace.select('body');
    if (standaloneSession) {
      const previous = standaloneSession; standaloneSession = null;
      filename = previous.filename; fileHandle = previous.fileHandle; hasSavedFile = previous.hasSavedFile;
      // The standalone workspace is suspended while a project is open. Restore
      // its immutable editor states, including undo and selection, rather than
      // treating the same draft as a newly imported document.
      load(previous.text, false); savedSource = previous.savedSource;
      const history=readModeHistory(previous.modeHistory);
      sourceModeState=previous.sourceModeState;
      sourceModeDoc=sourceModeState?.doc;
      sourceModeEntry=history.entry;sourceModeCommits=history.commits;sourceModeRedos=history.redos;
      if(previous.sourceVisible && sourceView.hidden)sourceView.open(previous.text);
      sourceView.restoreSession(previous.sourceVisible ? previous.sourceSession : null, previous.text);
      if (previous.sourceVisible) {
        sourceView.setSplit(previous.split);
        // Source edits may have had a preview render pending on project open.
        // The restored CodeMirror state is authoritative; retain only the old
        // rich selection, never overwrite its newly rebuilt projection.
        const {anchor,head} = previous.richState.selection, max = editor.state.doc.content.size;
        editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(
          editor.state.doc.resolve(Math.min(anchor,max)),editor.state.doc.resolve(Math.min(head,max)))));
      } else {
        sourceView.close();
        restoreRichSourceState(previous.richState,previous.text);
      }
    } else {
      loadNewDocument(DEFAULT_DOCUMENT_SOURCE);
    }

    updateSourceButton();
    updateFileTools();
  },
}});
projectPresentation=installProjectPresentation({editor,page:documentPage,getProject:()=>projectExplorer.model,openMain:()=>projectExplorer.openFile(projectExplorer.model.mainFileId),getComposition:()=>projectDocument.composition,requestLayout:()=>typesetPagination?.refresh(),ensureDocument:()=>{if(!sourceView.hidden)setSourceMode(false);showProjectComposition();}});
editor.on('transaction',updateEnvironment);
editor.on('update',scheduleDesktopTitle);
document.addEventListener('focusin',updateEnvironment);paper.addEventListener('input',updateEnvironment);
paper.addEventListener('selection-change',updateEnvironment,true);
paper.addEventListener('lineae-math-position',event=>{
  if(event.target.contains(document.activeElement))updateEnvironment();
});
updateEnvironment();
const tableGroup=document.createElement('div');tableGroup.className='tools';
const layoutGroup=document.createElement('div');layoutGroup.className='tools home-ribbon layout-ribbon';layoutGroup.id='layout-panel';
let syncLayoutParagraph;
const formatGroup=document.createElement('div');formatGroup.className='tools';
const referenceGroup=document.createElement('div');referenceGroup.className='tools';
const mathGroup=document.createElement('div');mathGroup.className='tools';
function groupButton(container,label,action,sourceAction) {
  const control=document.createElement('button');
  const [zh,en]=Array.isArray(label)?label:[label,label];
  control.type='button';control.dataset.sourceAction=sourceAction??zh;
  if(Array.isArray(label)){control.dataset.zh=zh;control.dataset.en=en;}
  control.textContent=Array.isArray(label)?t(zh,en):label;
  control.addEventListener('mousedown',event=>event.preventDefault());
  control.addEventListener('click',action);
  container.append(control);
  return control;
}
pagePaper=document.createElement('select');
for(const [value,label] of [['a4','A4'],['a5','A5'],['letter','Letter'],['legal','Legal']])pagePaper.append(new Option(label,value));
pagePaper.setAttribute('aria-label',t('纸张','Paper'));
pageOrientation=document.createElement('select');
pageOrientation.setAttribute('aria-label',t('方向','Orientation'));
pageMarginPreset=document.createElement('select');
for(const value of ['normal','narrow','wide','custom'])pageMarginPreset.append(new Option(value,value));
pageMarginPreset.setAttribute('aria-label',t('页边距预设','Margin preset'));
function marginInput(label){
  const input=document.createElement('input');
  input.type='text';input.style.width='64px';input.setAttribute('aria-label',label);input.placeholder=label;
  return input;
}
pageMarginTop=marginInput(t('上边距','Top margin'));
pageMarginRight=marginInput(t('右边距','Right margin'));
pageMarginBottom=marginInput(t('下边距','Bottom margin'));
pageMarginLeft=marginInput(t('左边距','Left margin'));
layoutColumns=document.createElement('select');
layoutColumns.setAttribute('aria-label',t('全局分栏','Global columns'));
layoutColumns.append(new Option(t('1 栏','1 column'),'1'),new Option(t('2 栏（twocolumn）','2 columns (twocolumn)'),'2'));
layoutLocalColumns=document.createElement('select');
layoutLocalColumns.setAttribute('aria-label',t('局部分栏','Local columns'));
for(let value=1;value<=20;value++)layoutLocalColumns.append(new Option(t(value+' 栏',value===1?'1 column':value+' columns'),value));
layoutLocalColumns.value='2';
let currentColumnArea=null;
function columnLengthField(name,label,value,max){
  const field=document.createElement('label');
  field.className='layout-field';
  const input=document.createElement('input');
  input.type='number';
  input.min='0';input.max=String(max);input.step='any';input.value=String(value);
  input.style.width='54px';
  input.setAttribute('aria-label',label);
  input.addEventListener('change',()=>{
    if(!input.value||!input.reportValidity())return;
    const transform=preamble=>writeColumnLength(preamble,name,input.valueAsNumber);
    if(sourceView.hidden)return updateNativeLayout(transform);
    sourceView.flush();
    const start=parseDocument(sourceView.value,{fragment:true})?.start;
    if(!start)return;
    sourceView.applyChanges(textPatch(start,transform(start)));
    sourceView.flush();
  });
  columnLengths.set(name,input);
  field.append(label,input,'pt');
  return field;
}
const gapField=columnLengthField('columnsep',t('栏间距','Gap'),10,72);
const ruleField=columnLengthField('columnseprule',t('分隔线','Rule'),0,5);
const balanceColumns=document.createElement('input');
balanceColumns.type='checkbox';
balanceColumns.checked=true;
const balanceField=document.createElement('label');
balanceField.className='layout-field';
balanceField.append(balanceColumns,t('末页平衡','Balance last page'));
const breakColumn=document.createElement('button');
breakColumn.type='button';
breakColumn.textContent=t('分栏符','Column break');
breakColumn.disabled=true;
breakColumn.addEventListener('mousedown',event=>event.preventDefault());
breakColumn.addEventListener('click',()=>insertColumnBreak(editor));
const insertColumnsButton=document.createElement('button');
insertColumnsButton.type='button';
insertColumnsButton.textContent=t('应用到选区','Apply to selection');
function layoutControls(...controls){
  const body=document.createElement('div');
  body.className='layout-group-controls ribbon-command-grid';
  body.append(...controls);
  return body;
}
const layoutPageSetupControls=layoutControls();
const layoutMarginControls=layoutControls();
const paperLabel=document.createElement('label');
paperLabel.className='layout-field';
paperLabel.append(icon('sourceFile'),pagePaper);
const orientationLabel=document.createElement('label');
orientationLabel.className='layout-field';
orientationLabel.append(icon('orientation'),pageOrientation);
const marginLabel=document.createElement('label');
marginLabel.className='layout-field';
marginLabel.append(icon('layout'),pageMarginPreset);
layoutPageSetupControls.append(paperLabel,orientationLabel,marginLabel);
for(const [sideText,input] of [[t('上边距','Top'),pageMarginTop],[t('右边距','Right'),pageMarginRight],[t('下边距','Bottom'),pageMarginBottom],[t('左边距','Left'),pageMarginLeft]]){
  const field=document.createElement('label');
  field.className='layout-field layout-margin-field';
  const caption=document.createElement('span');
  caption.textContent=sideText;
  field.append(caption,input);
  layoutMarginControls.append(field);
}
const columnsField=document.createElement('label');
columnsField.className='layout-field';
columnsField.append(icon('columns'),layoutColumns);
const localColumnsField=document.createElement('label');
localColumnsField.className='layout-field';
localColumnsField.append(icon('columns'),layoutLocalColumns,insertColumnsButton);
const layoutParagraphControls=layoutControls();
const layoutIndentDecrease=groupButton(layoutParagraphControls,['减少缩进','Decrease indent'],()=>indentSelectedParagraph(-1));
const layoutIndentIncrease=groupButton(layoutParagraphControls,['增加缩进','Increase indent'],()=>indentSelectedParagraph(1));
const layoutBefore=document.createElement('select');
layoutBefore.setAttribute('aria-label',t('段前间距','Space before'));
layoutBefore.append(new Option(t('段前 0pt','Before 0pt'),'0pt'),new Option(t('段前 6pt','Before 6pt'),'6pt'),new Option(t('段前 12pt','Before 12pt'),'12pt'));
const layoutAfter=document.createElement('select');
layoutAfter.setAttribute('aria-label',t('段后间距','Space after'));
layoutAfter.append(new Option(t('段后 0pt','After 0pt'),'0pt'),new Option(t('段后 6pt','After 6pt'),'6pt'),new Option(t('段后 12pt','After 12pt'),'12pt'));
layoutBefore.addEventListener('change',()=>updateSelectedParagraphs({spaceBefore:layoutBefore.value==='0pt'?null:layoutBefore.value}));
layoutAfter.addEventListener('change',()=>updateSelectedParagraphs({spaceAfter:layoutAfter.value==='0pt'?null:layoutAfter.value}));
layoutParagraphControls.append(layoutBefore,layoutAfter);
buildRibbonGroups(layoutGroup,[
  {id:'layout-page-setup',zh:'页面设置',en:'Page setup',iconName:'layout',body:layoutPageSetupControls},
  {id:'layout-margins',zh:'自定义边距',en:'Custom margins',iconName:'ruler',body:layoutMarginControls},
  {id:'layout-columns',zh:'分栏',en:'Columns',iconName:'columns',body:layoutControls(columnsField,localColumnsField,gapField,ruleField,balanceField,breakColumn)},
  {id:'layout-paragraph',zh:'段落',en:'Paragraph',iconName:'paragraph',body:layoutParagraphControls},
],['layout-paragraph','layout-columns','layout-margins','layout-page-setup']);
syncLayoutParagraph=()=>{
  if(!layoutBefore||!layoutAfter||desktopFolio?.active)return;
  const {$from,empty}=editor.state.selection;
  const area=$from.depth && $from.node(1).type.name==='multiColumn'?$from.node(1):null;
  breakColumn.disabled=!area||!empty||$from.depth!==2||$from.parent.type.name!=='paragraph';
  if(area!==currentColumnArea){
    currentColumnArea=area;
    layoutLocalColumns.value=String(area?.attrs.count??2);
    balanceColumns.checked=!area?.attrs.starred;
  }
  const attrs=editor.getAttributes('paragraph');
  layoutBefore.value=attrs.spaceBefore??'0pt';
  layoutAfter.value=attrs.spaceAfter??'0pt';
};
pagePaper.addEventListener('change',()=>updatePageSetup({paper:pagePaper.value}));
pageOrientation.addEventListener('change',()=>updatePageSetup({orientation:pageOrientation.value}));
layoutColumns.addEventListener('change',()=>updateGlobalColumns(layoutColumns.value));
insertColumnsButton.addEventListener('mousedown',event=>event.preventDefault());
insertColumnsButton.addEventListener('click',()=>insertMultiColumn(Number(layoutLocalColumns.value)||2,!balanceColumns.checked));
pageMarginPreset.addEventListener('change',()=>{
  if(MARGIN_PRESETS[pageMarginPreset.value])updatePageSetup({margin:MARGIN_PRESETS[pageMarginPreset.value]});
});
for(const [side,input] of [['top',pageMarginTop],['right',pageMarginRight],['bottom',pageMarginBottom],['left',pageMarginLeft]])input.addEventListener('change',()=>{
  const value=input.value.trim();
  if(/^\d+(?:\.\d+)?(?:mm|cm|in|pt)$/.test(value))updatePageSetup({margins:{[side]:value}});
  else input.value=pageSetup.margins[side];
});
editor.on('transaction',()=>syncLayoutParagraph?.());
editor.on('selectionUpdate',()=>syncLayoutParagraph?.());
applyPageSetup();
groupButton(tableGroup,'▦',chooseTableSize).setAttribute('aria-haspopup','dialog');
continueTablesButton=groupButton(tableGroup,['续表','Continue'],()=>{
  const enabled=!typesetPagination?.getTableContinuation();
  typesetPagination?.setTableContinuation(enabled);
  config.updateInterface({continuedTables:enabled});
  desktopFolio?.command('continuedTables',enabled);
  updateContinueTablesButton();
});
updateContinueTablesButton();
groupButton(tableGroup,['＋ 行','＋ Row'],addMatrixRow,'＋ Row');
groupButton(tableGroup,['＋ 列','＋ Column'],addMatrixColumn,'＋ Column');
groupButton(tableGroup,['－ 行','－ Row'],()=>editNativeTable('deleteRow')??editor.chain().focus(undefined,{scrollIntoView:false}).deleteRow().run(),'－ Row');
groupButton(tableGroup,['－ 列','－ Column'],()=>editNativeTable('deleteColumn')??editor.chain().focus(undefined,{scrollIntoView:false}).deleteColumn().run(),'－ Column');
groupButton(tableGroup,['删除表格','Delete table'],()=>editNativeTable('deleteTable')??deleteTableKeepingScroll(editor));
groupButton(tableGroup,['合并','Merge'],()=>editNativeTable('mergeCells')??editor.chain().focus(undefined,{scrollIntoView:false}).mergeCells().run(),'merge');
groupButton(tableGroup,['拆分','Split'],()=>editNativeTable('splitCell')??editor.chain().focus(undefined,{scrollIntoView:false}).splitCell().run(),'split');
groupButton(tableGroup,'booktabs',()=>{if(editor.isActive('table'))editor.chain().focus(undefined,{scrollIntoView:false}).updateAttributes('table',{booktabs:!editor.getAttributes('table').booktabs}).run();});
groupButton(tableGroup,['题注','Caption'],async()=>{
  if(!editor.isActive('table'))return;
  const value=await askText(t('表格题注（LaTeX）','Table caption (LaTeX)'),editor.getAttributes('table').caption??'');
  if(value!==null){
    const caption=value||null;
    editor.chain().focus(undefined,{scrollIntoView:false}).updateAttributes('table',{
      caption,captionEnabled:Boolean(caption),centered:true,
      placement:editor.getAttributes('table').placement??'htbp',
    }).run();
  }
});
groupButton(tableGroup,'label',async()=>{
  if(!editor.isActive('table'))return;
  const value=await askText(t('表格标签键','Table label key'),editor.getAttributes('table').label??'');
  if(value!==null)editor.chain().focus(undefined,{scrollIntoView:false}).updateAttributes('table',{label:value||null}).run();
});
groupButton(tableGroup,['边框','Borders'],async()=>{
  if(!editor.isActive('table'))return;
  const mode=await askText(t('边框：grid 全部、outer 外框、horizontal 横线、none 无','Borders: grid, outer, horizontal, none'),editor.getAttributes('table').borderMode??'grid');
  if(mode && ['grid','outer','horizontal','none'].includes(mode)) editor.chain().focus(undefined,{scrollIntoView:false}).updateAttributes('table',{borderMode:mode,booktabs:false}).run();
});
groupButton(tableGroup,['线宽','Rule width'],async()=>{
  if(!editor.isActive('table'))return;
  const width=await askText(t('表格线宽（例如 0.8pt）','Table rule width (e.g. 0.8pt)'),editor.getAttributes('table').borderWidth??'0.4pt');
  if(width!==null && (!width || /^\d+(?:\.\d+)?pt$/.test(width))) editor.chain().focus(undefined,{scrollIntoView:false}).updateAttributes('table',{borderWidth:width||null}).run();
});
for(const [label,align] of [[['左','Left'],'left'],[['中','Center'],'center'],[['右','Right'],'right']]) groupButton(tableGroup,label,()=>{
  if(!editor.isActive('table'))return;
  const type=editor.isActive('tableHeader')?'tableHeader':'tableCell';
  editor.chain().focus(undefined,{scrollIntoView:false}).updateAttributes(type,{align}).run();
});
function tableOption(label,control){
  const field=document.createElement('label');
  field.className='table-option';
  const text=document.createElement('span');
  text.textContent=label;
  control.setAttribute('aria-label',label);
  field.append(text,control);
  return field;
}
const tableStyles=[];
function tableSection(id,zh,en,iconName){
  const body=document.createElement('div');
  body.className='table-style-group-body';
  tableStyles.push({id,zh,en,iconName,body});
  return body;
}
const tableCaptionSection=tableSection('table-caption','题注','Caption','label');
const tableCaptionEnabled=document.createElement('input');tableCaptionEnabled.type='checkbox';
const tableCaptionInput=document.createElement('input');tableCaptionInput.type='text';tableCaptionInput.placeholder='Caption';
tableCaptionEnabled.setAttribute('aria-label',t('启用表格题注','Enable table caption'));
tableCaptionInput.setAttribute('aria-label',t('表格题注','Table caption'));
const tableCaptionToggleField=document.createElement('label');tableCaptionToggleField.className='table-option';
const tableCaptionToggleText=document.createElement('span');tableCaptionToggleText.textContent=t('题注','Caption');
tableCaptionToggleField.append(tableCaptionEnabled,tableCaptionToggleText);
const tableCaptionField=document.createElement('div');tableCaptionField.className='table-caption-field';tableCaptionField.append(tableCaptionInput);
tableCaptionSection.append(tableCaptionToggleField,tableCaptionField);
const tableRuleSection=tableSection('table-rules','边框样式','Border style','borders');
const tableLeftRule=document.createElement('input');tableLeftRule.type='checkbox';
const tableRightRule=document.createElement('input');tableRightRule.type='checkbox';
const tableMiddleVerticalRule=document.createElement('input');tableMiddleVerticalRule.type='checkbox';
const tableVerticalFirstRow=document.createElement('input');tableVerticalFirstRow.type='checkbox';
const tableTopRule=document.createElement('input');tableTopRule.type='checkbox';
const tableBottomRule=document.createElement('input');tableBottomRule.type='checkbox';
const tableRuleWidth=document.createElement('select');
for(const value of ['0.2pt','0.4pt','0.8pt','1pt'])tableRuleWidth.append(new Option(value,value));
const tableMidRule=document.createElement('select');
tableMidRule.append(new Option(t('无','None'),'none'),new Option(t('首行下方','After first row'),'first'),new Option(t('所有行下方','All rows'),'all'));
const tableRuleGrid=document.createElement('div');tableRuleGrid.className='table-options-grid table-rule-grid';
tableRuleGrid.append(
  tableOption(t('上边线','Top rule'),tableTopRule),
  tableOption(t('下边线','Bottom rule'),tableBottomRule),
  tableOption(t('竖线含首行','Rules in first row'),tableVerticalFirstRow),
  tableOption(t('中间线','Middle rule'),tableMidRule),
  tableOption(t('线宽','Line width'),tableRuleWidth),
  tableOption(t('左竖线','Left rule'),tableLeftRule),
  tableOption(t('中间竖线','Middle vertical rule'),tableMiddleVerticalRule),
  tableOption(t('右竖线','Right rule'),tableRightRule),
);
tableRuleSection.append(tableRuleGrid);
const tableStretchSection=tableSection('table-size','大小与间距','Size & spacing','ruler');
const tableArrayStretch=document.createElement('input');tableArrayStretch.type='number';tableArrayStretch.min='0.5';tableArrayStretch.max='3';tableArrayStretch.step='0.1';tableArrayStretch.value='1';
const tableFontSize=document.createElement('select');
for(const [value,label] of [['','默认'],['small','small'],['footnotesize','footnotesize'],['scriptsize','scriptsize'],['10pt','10pt'],['9pt','9pt']])tableFontSize.append(new Option(t(label,value),value));
const tableScale=document.createElement('input');tableScale.type='number';tableScale.min='0.3';tableScale.max='1.5';tableScale.step='0.05';tableScale.value='1';
const tableFitPage=document.createElement('input');tableFitPage.type='checkbox';
const tableStretchGrid=document.createElement('div');tableStretchGrid.className='table-options-grid';
tableStretchGrid.append(
  tableOption(t('行距','Row stretch'),tableArrayStretch),
  tableOption(t('字号','Font size'),tableFontSize),
  tableOption(t('缩放','Scale'),tableScale),
  tableOption(t('适应页宽','Fit page width'),tableFitPage),
);
tableStretchSection.append(tableStretchGrid);
function canonicalTableSource(node){
  const json=node.toJSON();
  return serialize({...json,attrs:{...json.attrs,tabularx:null,tblr:null,longtable:null}}).trim();
}
function tableColumnPreamble(table){
  return table.attrs.tabularx?.preamble??table.attrs.columns??'';
}
function tableJSONWithColumns(table,columns){
  const json=table.toJSON(),specs=columnSpecs(columns);
  json.attrs={...json.attrs,columns};
  json.content=json.content.map(row=>{
    let column=0;
    return {...row,content:row.content.map(cell=>{
      const align=specs?.[column]?.align;
      const next=align&&cell.attrs.spanTemplate?.verticalRules==null&&(cell.attrs.colspan??1)===1?{...cell,attrs:{...cell.attrs,align}}:cell;
      column+=cell.attrs.colspan??1;
      return next;
    })};
  });
  return json;
}
function importedTableFromJSON(json){
  const [parsed,...rest]=importBlocks(serialize(json).trim());
  return !rest.length&&parsed?.type==='table'?parsed:null;
}
function replaceActiveTableNode(parsed){
  if(!parsed||parsed.type!=='table'||!isInTable(editor.state))return false;
  const rect=selectedRect(editor.state),tablePos=rect.tableStart-1;
  const replacement=editor.schema.nodeFromJSON(parsed);
  const tr=editor.state.tr.replaceWith(tablePos,tablePos+rect.table.nodeSize,replacement);
  const rowIndex=Math.max(0,Math.min(rect.top,replacement.childCount-1));
  const target=replacement.child(rowIndex);
  const columnIndex=Math.max(0,Math.min(rect.left,target.childCount-1));
  let next=tablePos+2;
  replacement.forEach((before,_position,index)=>{if(index<rowIndex)next+=before.nodeSize;});
  target.forEach((before,_position,index)=>{if(index<columnIndex)next+=before.nodeSize;});
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(next+1,tr.doc.content.size))));
  editor.view.dispatch(closeHistory(tr));
  return true;
}
function rewriteCanonicalSourceTable(){
  if(!isInTable(editor.state))return false;
  const table=selectedRect(editor.state).table;
  if(!table.attrs.tabularx)return false;
  const [parsed,...rest]=importBlocks(canonicalTableSource(table));
  return !rest.length&&replaceActiveTableNode(parsed);
}
function setTableColumns(columns,{preserveAlign=false,columnAlign=null}={}){
  if(!columns||!isInTable(editor.state))return false;
  const table=selectedRect(editor.state).table;
  if(sourceBackedTable(table.attrs)){
    const parsed=rewriteSourceBackedColumns(table,columns);
    return parsed?replaceActiveTableNode(parsed):false;
  }
  const imported=importedTableFromJSON(tableJSONWithColumns(table,columns));
  if(imported&&sourceBackedTable(imported.attrs)&&!paragraphColumnWidths(columns))
    return replaceActiveTableNode(imported);
  const rect=selectedRect(editor.state);
  const tr=editor.state.tr.setNodeAttribute(rect.tableStart-1,'columns',columns);
  const specs=columnSpecs(columns);
  table.forEach((row,rowOffset)=>{
    let column=0,pos=rect.tableStart+rowOffset+1;
    row.forEach(cell=>{
      const align=columnAlign&&column===columnAlign.index?columnAlign.align
        :!preserveAlign?specs?.[column]?.align:null;
      if(align&&cell.attrs.spanTemplate?.verticalRules==null&&cell.attrs.colspan===1&&cell.attrs.align!==align)
        tr.setNodeMarkup(pos,undefined,{...cell.attrs,align});
      column+=cell.attrs.colspan??1;pos+=cell.nodeSize;
    });
  });
  editor.view.dispatch(closeHistory(tr));
  return isInTable(editor.state)&&tableColumnPreamble(selectedRect(editor.state).table)===columns;
}
function tableColumnAligns(table){
  // A spanning title in the first row can override the body alignment.
  const specs=columnSpecs(tableColumnPreamble(table));
  if(specs?.length)return specs.map(spec=>spec.align);
  const aligns=[];
  table.firstChild?.forEach(cell=>{
    const align=cell.attrs.align??'center';
    for(let span=cell.attrs.colspan??1;span>0;span--)aligns.push(align);
  });
  return aligns;
}
function setTableFitPage(enabled){
  if(!isInTable(editor.state))return false;
  const table=selectedRect(editor.state).table;
  const aligns=tableColumnAligns(table);
  const count=aligns.length||table.firstChild?.childCount||1;
  const letter=align=>({left:'l',center:'c',right:'r'}[align]??'c');
  const boundaries=columnBoundaries(tableColumnPreamble(table));
  const keepRules=columns=>columns.map((col,i)=>'|'.repeat(boundaries[i]?.rules??0)+col).join('')+
    '|'.repeat(boundaries[count]?.rules??0);
  if(enabled){
    const widths=paragraphColumnWidths(fitPageTableColumns(tableColumnWidth(),count,1))??Array(count).fill(12);
    const prefix={left:'',center:'>{\\centering\\arraybackslash}',right:'>{\\raggedleft\\arraybackslash}'};
    return setTableColumns(keepRules(widths.map((width,index)=>(prefix[aligns[index]]??'')+'p{'+Number(width).toFixed(2)+'pt}')),{preserveAlign:true});
  }
  return setTableColumns(keepRules(aligns.map(letter))||'c'.repeat(count));
}
function updateTableRules(table,patch){
  // ProseMirror shares attributes with toJSON(). Copy only records we edit.
  const json=table.toJSON();
  const attrs=json.attrs={...json.attrs};
  if(attrs.tabularx){
    if(serialize(json).trim()!==canonicalTableSource(table))return false;
    attrs.tabularx=null;
  }
  const vertical=['leftRule','middleVerticalRule','rightRule'].find(key=>key in patch);
  if(vertical){
    attrs.columns||='l'.repeat(table.firstChild.childCount);
    const last=columnBoundaries(attrs.columns).length-1;
    const from=vertical==='leftRule'?0:vertical==='rightRule'?last:1;
    const to=vertical==='middleVerticalRule'?last-1:from;
    for(let i=from;i<=to;i++)attrs.columns=setColumnRule(attrs.columns,i,patch[vertical]);
  }else{
    const rules=inferredTableRules(table);
    const top=patch.topRule??rules.top,bottom=patch.bottomRule??rules.bottom;
    const mid=patch.midRuleMode??rules.mid;
    const setRule=(list,name,on)=>{
      if(!on)return (list??[]).filter(rule=>rule!==name);
      return list?.includes(name)?list:[...(list??[]),name];
    };
    json.content.forEach((row,index)=>{
      row.attrs={...row.attrs};
      if(index===0)row.attrs.rules=setRule(row.attrs.rules,'\\toprule',top);
      else if('midRuleMode' in patch)row.attrs.rules=setRule(row.attrs.rules,'\\midrule',mid==='all'||mid==='first'&&index===1);
    });
    attrs.trailingRules=setRule(attrs.trailingRules,'\\bottomrule',bottom);
    attrs.booktabs=top||bottom||mid!=='none';
  }
  const parsed=importedTableFromJSON(json);
  if(!parsed||serialize(parsed).trim()!==serialize(json).trim())return false;
  return replaceActiveTableNode(parsed);
}
function updateTableAttributes(patch,focus=true){
  if(Object.keys(patch).length===1&&['fontSize','arrayStretch','tableScale'].some(key=>Object.hasOwn(patch,key))&&
    (nativeTexPreview?.focusedCaret?.()||nativeWorkspaceRequested()&&nativeTexPreview?.verifiedCaret?.(true)))
    return editNativeTable('style',patch);
  const lineKeys=['leftRule','rightRule','middleVerticalRule','topRule','bottomRule','midRuleMode'];
  if(isInTable(editor.state)&&lineKeys.some(key=>key in patch)){
    const table=selectedRect(editor.state).table;
    if(!table.attrs.borderMode&&!table.attrs.tblr&&!table.attrs.longtable)return updateTableRules(table,patch);
    patch={...patch,borderMode:null,booktabs:false,horizontalRuleMode:null};
  }
  if(editor.isActive('table')){
    const current=editor.getAttributes('table');
    if(Object.entries(patch).every(([key,value])=>current[key]===value))return;
    const table=selectedRect(editor.state).table;
    const canonical=table.attrs.tabularx&&serialize(table.toJSON()).trim()===canonicalTableSource(table);
    const chain=editor.chain();
    if(focus)chain.focus(undefined,{scrollIntoView:false}).command(({tr})=>Boolean(closeHistory(tr)));
    chain.updateAttributes('table',patch).run();
    if(canonical)rewriteCanonicalSourceTable();
  }
}
function syncTableControls(){
  const attrs=editor.isActive('table')?editor.getAttributes('table'):null;
  const disabled=!attrs;
  tableCaptionEnabled.checked=Boolean(attrs&&(attrs.captionEnabled||attrs.caption!=null));
  tableCaptionInput.disabled=disabled||!tableCaptionEnabled.checked;
  if(document.activeElement!==tableCaptionInput)tableCaptionInput.value=attrs?.caption??'';
  const boundaries=columnBoundaries(attrs?.columns??'');
  tableLeftRule.checked=Boolean(attrs?.leftRule||boundaries[0].rules);
  tableRightRule.checked=Boolean(attrs?.rightRule||boundaries.at(-1).rules);
  tableMiddleVerticalRule.checked=Boolean(attrs?.middleVerticalRule||boundaries.length>2&&boundaries.slice(1,-1).every(item=>item.rules));
  tableVerticalFirstRow.checked=attrs?.verticalFirstRow!==false;
  const rules=attrs&&isInTable(editor.state)?inferredTableRules(selectedRect(editor.state).table):{top:false,bottom:false,mid:'none'};
  tableTopRule.checked=rules.top;
  tableBottomRule.checked=rules.bottom;
  tableMidRule.value=rules.mid;
  tableRuleWidth.value=attrs?.ruleWidth??(attrs?.borderWidth??'0.4pt');
  tableArrayStretch.value=attrs?.arrayStretch??'1';
  tableFontSize.value=attrs?.fontSize??'';
  tableScale.value=attrs?.tableScale??'1';
  tableFitPage.checked=Boolean(paragraphColumnWidths(attrs?.columns));
  tableFitPage.disabled=disabled;
}
tableCaptionEnabled.addEventListener('change',()=>updateTableAttributes({captionEnabled:tableCaptionEnabled.checked,caption:tableCaptionEnabled.checked?(editor.getAttributes('table').caption??''):null,centered:true,placement:editor.getAttributes('table').placement??'htbp'}));
tableCaptionInput.addEventListener('input',()=>{if(!desktopFolio?.active&&editor.isActive('table'))updateTableAttributes({caption:tableCaptionInput.value,captionEnabled:true,centered:true},false);});
tableCaptionInput.addEventListener('focus',()=>!desktopFolio?.active&&editor.view.dispatch(closeHistory(editor.state.tr)));
tableCaptionInput.addEventListener('blur',()=>!desktopFolio?.active&&editor.view.dispatch(closeHistory(editor.state.tr)));
for(const [control,key] of [[tableLeftRule,'leftRule'],[tableRightRule,'rightRule'],[tableMiddleVerticalRule,'middleVerticalRule'],[tableVerticalFirstRow,'verticalFirstRow'],[tableTopRule,'topRule'],[tableBottomRule,'bottomRule']])control.addEventListener('change',()=>updateTableAttributes({[key]:control.checked}));
tableMidRule.addEventListener('change',()=>updateTableAttributes({midRuleMode:tableMidRule.value}));
tableRuleWidth.addEventListener('change',()=>updateTableAttributes({borderWidth:tableRuleWidth.value}));
tableArrayStretch.addEventListener('change',()=>updateTableAttributes({arrayStretch:Number(tableArrayStretch.value)||1}));
tableFontSize.addEventListener('change',()=>updateTableAttributes({fontSize:tableFontSize.value||null}));
tableScale.addEventListener('change',()=>updateTableAttributes({tableScale:Number(tableScale.value)||1}));
tableFitPage.addEventListener('change',()=>setTableFitPage(tableFitPage.checked));
editor.on('transaction',syncTableControls);editor.on('selectionUpdate',syncTableControls);syncTableControls();
groupButton(formatGroup,'B',withNativeTextCommand('toggleBold',()=>editor.chain().focus().toggleBold().run()));
for (const [align,label] of [['left',['左对齐','Align left']],['right',['右对齐','Align right']],['center',['居中','Center']]]) {
  groupButton(formatGroup,label,withNativeTextCommand('align'+align[0].toUpperCase()+align.slice(1),()=>setParagraphAlignment(align)));
}
groupButton(formatGroup,'I',withNativeTextCommand('toggleItalic',()=>editor.chain().focus().toggleItalic().run()));
groupButton(formatGroup,'U',withNativeTextCommand('toggleUnderline',()=>editor.chain().focus().toggleMark('underline').run()));
groupButton(formatGroup,'S',withNativeTextCommand('toggleStrike',()=>editor.chain().focus().toggleStrike().run()));
groupButton(formatGroup,['清除格式','Clear formatting'],withNativeTextCommand('clearFormatting',()=>editor.chain().focus().unsetAllMarks().run()));
groupButton(formatGroup,'code',withNativeTextCommand('toggleCode',()=>editor.chain().focus().toggleCode().run()));
groupButton(formatGroup,'quote',withNativeTextCommand('toggleBlockquote',()=>editor.chain().focus().toggleBlockquote().run()));
groupButton(formatGroup,'hr',()=>editor.chain().focus().setHorizontalRule().run());
groupButton(formatGroup,'x²',withNativeTextCommand('toggleSuperscript',()=>editor.chain().focus().toggleMark('superscript').run()));
groupButton(formatGroup,'x₂',withNativeTextCommand('toggleSubscript',()=>editor.chain().focus().toggleMark('subscript').run()));
groupButton(formatGroup,'sc',withNativeTextCommand('toggleSmallCaps',()=>editor.chain().focus().toggleMark('smallcaps').run()));
groupButton(formatGroup,'box',withNativeTextCommand('toggleBox',()=>spaceOverlay.toggleBox())).dataset.shortcut='editor.toggleBox';
groupButton(formatGroup,'\\LaTeX',()=>insertTextCommand('LaTeX'));
groupButton(formatGroup,'\\TeX',()=>insertTextCommand('TeX'));
const spaceOverlay=installSpaceOverlay(editor,paper,{selectionFocus:zoom});
const formattingMarks = groupButton(formatGroup,'¶',()=>{
  config.updateInterface({formattingMarks:!config.value.interface.formattingMarks});
  updateEditorDisplayPreferences();
});
function applyWorkspaceAppearance(){
  const ui=config.value.interface,root=document.documentElement;
  root.toggleAttribute('data-full-web-ribbon',ui.webFullWidthToolbar);
  root.toggleAttribute('data-full-desktop-ribbon',ui.desktopFullWidthToolbar);
  root.toggleAttribute('data-start-motion',ui.startPageMotion);
  root.dataset.startLayout=ui.startPageLayout==='auto'?(window.lineaeDesktop?'full':'window'):ui.startPageLayout;
  root.style.setProperty('--desktop-caption-extra',ui.desktopTitlebarExtraHeight+'px');
  root.style.setProperty('--desktop-ribbon-radius',ui.desktopToolbarCornerRadius+'px');
  root.style.setProperty('--document-scrollbar-width',ui.documentScrollbarWidth+'px');
  typesetPagination?.setCompactPageSpace(ui.hidePageMargins);
  nativeTexPreview?.setCompactPageSpace?.(ui.hidePageMargins);
  if(desktopFolio?.active){
    desktopFolio.command('hidePageMargins',ui.hidePageMargins);
    desktopFolio.command('linked',ui.linkedWordOutlines);
  }
}
document.addEventListener('lineae-page-space-change',event=>{
  config.updateInterface({hidePageMargins:event.detail});
  applyWorkspaceAppearance();
});
applyWorkspaceAppearance();
function updateEditorDisplayPreferences() {
  const { formattingMarks:showMarks, caretMotion }=config.value.interface;
  documentPage.dataset.formattingMarks=String(showMarks);
  document.body.toggleAttribute('data-show-formatting-marks',showMarks);
  documentPage.dataset.caretMotion=String(caretMotion);
  spaceOverlay.setFormattingMarks(showMarks);
  formattingMarks.setAttribute('aria-pressed',String(showMarks));
}
updateEditorDisplayPreferences();
groupButton(formatGroup,'desc',()=>editor.chain().focus().insertContent({type:'descriptionList',content:[{type:'descriptionItem',attrs:{term:''},content:[{type:'paragraph'}]}]}).run());
function setListStyle(style) {
  if(editor.isActive('orderedList'))editor.chain().focus().updateAttributes('orderedList',{labelStyle:style}).run();
  else if(editor.isActive('bulletList'))editor.chain().focus().updateAttributes('bulletList',{marker:style}).run();
}
groupButton(formatGroup,'1.',()=>setListStyle('decimal'));
groupButton(formatGroup,['切换标记','Cycle marker'],withNativeTextCommand('toggleContextMarker',()=>{
  editor.view.focus();return shortcutActions.editor.toggleContextMarker();
})).dataset.shortcut='editor.toggleContextMarker';
groupButton(formatGroup,['列表降一级','Indent list item'],()=>indentListItem(editor));
groupButton(formatGroup,['列表升一级','Outdent list item'],()=>editor.chain().focus().liftListItem('listItem').run());
groupButton(formatGroup,'a.',()=>setListStyle('lower-alpha'));
groupButton(formatGroup,'A.',()=>setListStyle('upper-alpha'));
groupButton(formatGroup,'I.',()=>setListStyle('upper-roman'));
groupButton(formatGroup,'甲',()=>setListStyle('cjk-heavenly-stem'));
groupButton(formatGroup,'•',async()=>{const value=await askText(t('项目符号','Bullet marker'),'•');if(value)setListStyle(value);});
groupButton(referenceGroup,'label',async()=>{
  if (activeMath() || formulaAtSelection()) return editFormulaLabel();
  if(editor.isActive('heading')){
    const value=await askText(t('标签键','Label key'),editor.getAttributes('heading').label??'');
    if(value!==null)editor.chain().focus().updateAttributes('heading',value?{label:value}:{label:null,labelSource:null}).run();
  } else {
    const value=await askText(t('标签键','Label key'));
    if(value)editor.chain().focus().insertContent({type:'label',attrs:{key:value}}).run();
  }
});
groupButton(referenceGroup,'ref',async()=>{
  const labels=projectReferenceLabels();
  const value=labels.length?await chooseReference(labels):await askText(t('引用标签','Reference label'));
  if(value)editor.chain().focus().insertContent({type:'ref',attrs:{key:value}}).run();
});
groupButton(referenceGroup,'refs',async()=>{
  const labels=projectReferenceLabels();
  const value=labels.length?await chooseReference(labels):null;
  if(value)editor.chain().focus().insertContent({type:'ref',attrs:{key:value}}).run();
});
groupButton(referenceGroup,'eqref',async()=>{
  const labels=projectReferenceLabels().filter(item=>item.kind==='equation');
  const value=labels.length?await chooseReference(labels):await askText(t('公式标签','Equation label'));
  if(value)editor.chain().focus().insertContent({type:'ref',attrs:{key:value,equation:true}}).run();
});
groupButton(referenceGroup,'fn',()=>startFootnote(nativeTexPreview.hasNativeTextFocus?.()));
function readBibliographyManager(){
  const project=projectExplorer.model;
  const text=currentDocumentText();
  const files=new Map();
  if(project){
    for(const file of project.files.values()){
      if(file.kind!=='bib'||file.missing)continue;
      files.set(file.path,{id:file.id,draft:file.id===project.activeFileId?text:file.draft});
    }
  }
  const state=project?{sources:[...files].map(([path,file])=>({path,sourceText:file.draft}))}:readBibliographyMetadata(text);
  const parsed=projectFileKind==='bib'?null:parseDocument(text,{fragment:true});
  const inline=parsed?documentBibliographies(text,parsed):[];
  return {generation:documentGeneration,project,files,text,state,inline,allowImport:!project&&Boolean(parsed?.end),
    activePath:projectFileKind==='bib'?filename:undefined,
    texSource:projectFileKind==='bib'?project?.file(project.mainFileId).draft:text};
}
function commitBibliographyManager(context,state){
  const {project,text,files}=context;
  if(context.generation!==documentGeneration||currentDocumentText()!==text||projectExplorer.model!==project||
      projectExplorer.busy||editor.view.composing||sourceView.composing)return false;
  if(!project){
    if(!context.allowImport)return false;
    const draft=writeBibliographyMetadata(text,state);
    if(draft===text)return true;
    const parsed=parseDocument(draft);
    if(!parsed?.end||!applyMetadataEdit(text,{draft,preamble:parsed.start,change:textPatch(text,draft)[0]}))return false;
    citationLibrary.restoreState(state);
    refreshReferences(paper,editor);
    return true;
  }
  const drafts=new Map();
  for(const entry of state.sources){
    const before=files.get(entry.path),file=project.files.get(entry.path);
    if(!file||file.missing||before?.id!==file.id)return false;
    const current=file.id===project.activeFileId?text:file.draft;
    if(current!==before.draft)return false;
    if(entry.sourceText!==current)drafts.set(file.id,entry.sourceText);
  }
  const active=drafts.get(project.activeFileId);
  drafts.delete(project.activeFileId);
  if(desktopFolio?.active&&(!desktopFolio.finish()||active!==undefined))return false;
  project.editDrafts(drafts);
  if(desktopFolio?.active&&drafts.size)desktopFolio.command('bibliographyFiles',{
    before:text,files:[...drafts].map(([id,draft])=>[project.file(id).path,draft])
  });
  if(active!==undefined){
    sourceView.applyChanges(textPatch(text,active));
    sourceView.flush();
  }
  projectExplorer.changed();
  if(projectFileKind!=='bib'){
    const parsed=parseDocument(text,{fragment:true});
    if(parsed){loadCitationPreview(text,parsed);refreshReferences(paper,editor);}
  }
  nativeTexPreview?.refresh();
  return true;
}

async function manageCitations(){
  try{
    const generation=documentGeneration;
    let documentBefore=editor.state.doc, citation;
    const entry=await openCitationPanel({
      library: citationLibrary,
      texSource: source(),
      onLocateMissing: locateMissingCitation,
      isCurrent: ()=>generation===documentGeneration&&editor.state.doc===documentBefore,
      onChange: rename => {
        if(!rename)return persistCitationState();
        const context=documentModuleSource.read();
        const applied=applyCitationRenames(context.text,{[rename.oldKey]:rename.newKey});
        const draft=writeBibliographyMetadata(applied.text,citationLibrary.exportState());
        const [change]=textPatch(context.text,draft);
        if(change&&!documentModuleSource.commit(context,{draft,change},true)){
          citationLibrary.restoreState(readBibliographyMetadata(context.text));
          return false;
        }
        documentBefore=editor.state.doc;
        return draft;
      },
      onInsertCitation: value => { citation=value; },
      onInsertBibliography: ({ command }) => {
        const context=documentModuleSource.read();
        const {text,fragment}=context;
        const index=editor.state.selection.$from.index(0);
        const mapped=sourceProjection(text,editor.getJSON(),{fragment});
        const block=mapped?.blocks.find(b=>b.index<=index&&index<b.index+b.count);
        if(!block||projectDocument.composition)return false;
        const from=block.to, eol=eolAt(text,from);
        const gap=eol+eol;
        const insert=(block.raw.endsWith(gap)?'':gap)+command+(text.startsWith(gap,from)?'':gap);
        const draft=text.slice(0,from)+insert+text.slice(from);
        if(!documentModuleSource.commit(context,{draft,change:{from,to:from,insert}},true))return false;
        documentBefore=editor.state.doc;
        return true;
      },
    });
    if(!entry || editor.state.doc!==documentBefore)return;
    const attrs=citation?referenceAt(citation.command):{key:entry.key};
    if(!attrs || (citation && attrs.end!==citation.command.length))throw new Error(t('请检查引用命令和注释','Check the citation command and notes'));
    const scan=scanTexCitations(source());
    const classic=scan.bibliography.map(({path})=>path.endsWith('.bib')?path:path+'.bib');
    const resources=[...scan.resources.map(item=>item.path),...classic];
    const attachments=new Map(), missing=[];
    for(const {file,blob} of citation?.entries??[entry]){
      if(attachments.has(file))continue;
      const name=file.split('/').at(-1);
      if(!/^[\p{L}\p{N}_. -]+\.bib$/iu.test(name))throw new Error(t('文献文件名不受支持','Unsupported bibliography filename'));
      const linked=resources.filter(path=>path.split('/').at(-1)===name);
      const path=linked[0]??file;
      if(linked.length>1 || (!linked.length && classic.length) || !safeProjectPath(path) ||
         (path!==file && citationLibrary.getSource(path)))throw new Error(t('请关联文档中声明的文献文件','Attach the bibliography declared in the document'));
      attachments.set(file,{path,blob});
      if(!linked.length)missing.push(path);
    }
    for(const [file,{path,blob}] of attachments){
      if(path!==file) citationLibrary.setSourcePath(file,path);
      rememberAsset(path,blob);
    }
    if(missing.length) {
      const eol=documentParts.eol;
      const hasBiblatex=/\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{[^{}]*\bbiblatex\b[^{}]*\}/.test(documentParts.start);
      const declarations=(hasBiblatex?'':'\\usepackage{biblatex}'+eol)+missing.map(path=>'\\addbibresource{'+path+'}'+eol).join('');
      const previous=documentParts.start;
      const start=previous.replace(/^\\begin\{document\}/m,()=>declarations+'\\begin{document}');
      if(importedSource?.startsWith(previous))importedSource=start+importedSource.slice(previous.length);
      documentParts={...documentParts,start};
    }
    persistCitationState();
    editor.chain().focus().insertContent({type:'cite',attrs}).run();
  }catch(error){
    document.querySelector('#status').hidden=false;
    document.querySelector('#status').textContent=error.message;
  }finally{
    refreshReferences(paper);
  }
}
groupButton(referenceGroup,'cite',manageCitations);

groupButton(referenceGroup,'toc',toggleDocumentContents);
groupButton(referenceGroup,['大纲','Outline'],documentOutline.show);
groupButton(referenceGroup,'short',async()=>{
  if(!editor.isActive('heading'))return;
  const current=editor.getAttributes('heading').shortTitle??'';
  const value=await askText(t('短标题','Short title'),current);
  if(value===null||value===current.replace(/[\r\n]/g,'').trim())return;
  editor.chain().focus().updateAttributes('heading',{shortTitle:shortTitleInput(value)||null}).run();
});
groupButton(referenceGroup,'title',structureCommands.title);
groupButton(referenceGroup,'author',structureCommands.author);
groupButton(referenceGroup,'date',structureCommands.date);
groupButton(mathGroup,'$',()=>insertMath());
groupButton(mathGroup,'$$',()=>insertMath(true)).dataset.shortcut='editor.insertDisplayMath';
groupButton(mathGroup,'equation',()=>insertEquation());
const equationLabelKey=/^[\p{L}\p{N}:_.-]*$/u;
function formulaRowLabels(body) {
  return formulaLabelOffsets(body).flatMap(from=>{
    const reference=referenceAt(body,from);
    return reference?[{...reference,from}]:[];
  });
}
function formulaLabelPatch(body,existing,label,eol) {
  if(existing&&label)return {from:existing.keyFrom,to:existing.keyTo,insert:label};
  if(existing){
    const from=body.lastIndexOf('\n',existing.from-1)+1;
    const ending=/^[ \t]*(?:\r\n?|\n)/.exec(body.slice(existing.end));
    // Removing a label on its own line must not leave a paragraph break in
    // display math. Never consume a neighboring comment or a row separator.
    return ending&&!body.slice(from,existing.from).trim()
      ? {from,to:existing.end+ending[0].length,insert:''}
      : {from:existing.from,to:existing.end,insert:''};
  }
  const at=body.trimEnd().length;
  const lastLine=body.slice(body.lastIndexOf('\n',at-1)+1,at);
  const comment=/(^|[^\\])(?:\\\\)*%/.test(lastLine);
  return {from:at,to:at,insert:(comment?eol:'')+'\\label{'+label+'}'};
}
function formulaLabelAttrs(node,updated) {
  return {...node.attrs,latex:updated.attrs.latex,label:updated.attrs.label??null,labelRow:null,
    labelSource:updated.attrs.labelSource??null,labelBefore:Boolean(updated.attrs.labelBefore)};
}
async function editNativeEquationLabel(caret) {
  const {formula,atom,slot}=caret;
  const target=nativeFormulaPosition(formula);
  if(target?.type!=='mathBlock')return false;
  const {node,position,composition,file,project}=target,{state}=editor;
  const {source,outerFrom16,outerTo16,math}=formula;
  const equation=node.attrs.delimiter==='equation';
  const cell=/^formula\/body\/0\/cell\.(\d+)\.\d+(?:\/|$)/.exec(`${atom.path}/${slot.role}`);
  const range=equation?{from:0,to:math.source.length}:node.attrs.latex===math.source&&cell&&
    alignmentLabelRange(math.source,Number(cell[1]));
  if(!range)return false;
  const body=math.source.slice(range.from,range.to);
  const labels=formulaRowLabels(body);
  if(labels.length>1)return false;
  const [existing]=labels,field=document.activeElement;
  const label=await askText(t('公式标签','Equation label'),existing?.key??'');
  if(label===null||label===(existing?.key??'')||!equationLabelKey.test(label)||
     editor.state.doc!==state.doc||!nativeFormulaPosition(formula))return false;
  if(field?.isConnected&&sourceView.hidden)field.focus({preventScroll:true});
  let {from,to,insert}=formulaLabelPatch(body,existing,label,eolAt(source,formula.from16+range.from));
  from+=formula.from16+range.from;to+=formula.from16+range.from;
  const draft=source.slice(0,from)+insert+source.slice(to);
  const [updated]=importBlocks(draft.slice(outerFrom16,outerTo16+insert.length-(to-from)));
  if(updated?.type!=='mathBlock'||(equation?updated.attrs.delimiter!=='equation':
    displayEnvironment(updated.attrs.latex)!==displayEnvironment(math.source)))return false;
  const tr=editor.state.tr.setNodeMarkup(position,undefined,formulaLabelAttrs(node,updated));
  if(composition){
    const updates=projectDocument.changes(tr.doc.toJSON());
    if(updates?.get(file.id)!==draft)return false;
    for(const [id,text] of updates)if(id!==file.id&&text!==project.file(id).draft)return false;
    editor.view.dispatch(closeHistory(tr));
    return editor.state.doc!==state.doc;
  }
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  return Boolean(projected&&dispatchNativeParagraphChange(editor.state,tr,source,draft,{from,to,insert},projected));
}
async function editFormulaLabel() {
  const native=nativeTexPreview.focusedCaret?.();
  if(native?.kind==='math')return editNativeEquationLabel(native);
  const field=activeMath();
  const position=field?.closest('[data-math-view]')?.getMathPosition?.() ?? formulaAtSelection()?.position;
  if (position === undefined) return;
  const node=editor.state.doc.nodeAt(position);
  if(node?.type.name!=='mathBlock')return;
  const alignment=/^(?:align|alignat|flalign)$/.test(displayEnvironment(node.attrs.latex) ?? '');
  if(node.attrs.delimiter!=='equation' && !alignment)return;
  const model=field?._mathfield?.model;
  const cursorRow=model && mathPositionPath(model,field.position).find(([branch])=>Array.isArray(branch))?.[0][0];
  const numbered=numberedMathRows(node.attrs).filter(row=>!row.unnumbered);
  const row=numbered.find(item=>item.index===cursorRow) ?? numbered.find(item=>item.index===node.attrs.labelRow) ?? numbered[0];
  if(!row||node.attrs.latex.includes('\\placeholder{'))return;
  const text=serialize(node.toJSON()).trim();
  const range=alignment ? alignmentLabelRange(text,row.index) :
    {from:'\\begin{equation}'.length,to:text.length-'\\end{equation}'.length};
  if(!range)return;
  const body=text.slice(range.from,range.to),labels=formulaRowLabels(body);
  if(labels.length>1)return;
  const [existing]=labels;
  const label=await askText(t('公式标签','Equation label'),existing?.key??'');
  const currentPosition=field?.closest('[data-math-view]')?.getMathPosition?.() ?? position;
  const current=editor.state.doc.nodeAt(currentPosition);
  if(label===null || label===(existing?.key??'') || !equationLabelKey.test(label) || current!==node)return;
  const {from,to,insert}=formulaLabelPatch(body,existing,label,eolAt(text,range.from));
  const [updated,...rest]=importBlocks(text.slice(0,range.from+from)+insert+text.slice(range.from+to));
  if(rest.length||updated?.type!=='mathBlock'||(updated.attrs.delimiter??null)!==node.attrs.delimiter)return;
  const tr=editor.state.tr.setNodeMarkup(currentPosition,undefined,formulaLabelAttrs(current,updated));
  tr.setMeta('lineae-math-label',true);
  editor.view.dispatch(closeHistory(tr));
  // Focus the keyboard sink now so a subsequent click can cancel MathLive's deferred focus.
  if(field?.isConnected)focusMathKeyboard(field);
}
groupButton(mathGroup,'equation label',editFormulaLabel);
// Use the same commands as completion. Each key remains a real ribbon
// control so the existing keyboard and overflow routes keep working.
for(const [group,symbols] of [
  ['symbols','∞infty ±pm ×times ÷div ≤leq ≥geq ≠neq ≈approx ∈in ∉notin ⊂subset ⊆subseteq ∪cup ∩cap →to ⇒Rightarrow ∀forall ∃exists ∂partial ∇nabla'],
  ['greek','αalpha βbeta γgamma δdelta εepsilon θtheta λlambda μmu πpi ρrho σsigma φphi ωomega ΔDelta ΣSigma ΩOmega'],
]){
  for(const pair of symbols.split(' ')){
    const glyph=pair[0],name=pair.slice(1);
    const control=groupButton(mathGroup,glyph,()=>runNativeMathToolbarCommand(name,
      ()=>insertFormulaCommand(formulaCommands[name],activeMath())),name);
    control.dataset.symbolGroup=group;
    control.title='\\'+name;
    control.setAttribute('aria-label',glyph+' '+control.title);
  }
}
function runNativeMathToolbarCommand(command,fallback){
  if(nativeTexPreview.hasNativeMathFocus?.())return nativeTexPreview.runMathCommand(command);
  return fallback();
}
groupButton(mathGroup,'frac',()=>runNativeMathToolbarCommand('frac',()=>{
  const field=activeMath();
  if(field)return runMathShortcut('frac',field,{repeat:false});
  return insertMath(false,'\\frac{\\placeholder{}}{\\placeholder{}}');
})).dataset.shortcut='math.frac';
groupButton(mathGroup,['公式换行','Math line break'],()=>nativeTexPreview.hasNativeMathFocus?.()
  ?nativeTexPreview.runMathCommand('enterLine'):activeMath()?.dispatchEvent(new Event('lineae-math-newline')));
groupButton(mathGroup,['退出公式','Exit formula'],()=>nativeTexPreview.hasNativeMathFocus?.()
  ?nativeTexPreview.runMathCommand('leaveFormula'):activeMath()?.dispatchEvent(new Event('lineae-leave-formula'))).dataset.shortcut='math.leaveFormula';
for (const [label,command,latex] of [
  ['sqrt','sqrt','\\sqrt{\\placeholder{}}'],
  ['ⁿ√','indexedRoot','\\sqrt[\\placeholder{}]{\\placeholder{}}'],
  ...['sum','int','prod','iint','iiint','oint','oiint'].map(name=>[
    ['sum','int'].includes(name) ? name : '\\'+name,name,'\\'+name+'\\mathord{\\placeholder{}}',
  ]),
]) {
  groupButton(mathGroup,label,()=>runNativeMathToolbarCommand(command,()=>{
    const field=activeMath();
    if(field)return runMathShortcut(command,field,{repeat:false});
    return insertMath(false,latex);
  })).dataset.shortcut='math.'+command;
}
groupButton(mathGroup,'\\left',()=>runNativeMathToolbarCommand('left',()=>chooseMathDelimiters(activeMath())));
groupButton(mathGroup,'\\right',()=>runNativeMathToolbarCommand('right',()=>chooseMathDelimiters(activeMath(),true)));
groupButton(mathGroup,['单括号','Literal fence'],()=>armLiteralFence(activeMath()));
groupButton(mathGroup,'matrix',()=>runNativeMathToolbarCommand('matrix',()=>insertMath(false,matrixSource('matrix'))));
groupButton(mathGroup,'cases',()=>runNativeMathToolbarCommand('cases',insertCases));
groupButton(mathGroup,'align',mathEnvironments.align);
groupButton(mathGroup,'align*',mathEnvironments['align*']);
for(const name of ['gather','multline'])groupButton(mathGroup,name,mathEnvironments[name]);
for(const [command,sample] of [['mathbb','ℝ'],['mathcal','𝒜'],['mathscr','ℱ'],['mathfrak','𝔤']]){
  const button=groupButton(mathGroup,sample,()=>{
    if(!nativeTexPreview.hasNativeMathFocus?.())completionActions(activeMath())[command]();
  },command);
  button.title='\\'+command;
  button.setAttribute('aria-label',button.title);
}
groupButton(mathGroup,['行间样式','Display style'],()=>runNativeMathToolbarCommand('toggleDisplayStyle',
  ()=>completionActions(activeMath()).displaystyle()),'displaystyle');

const header=document.querySelector('header');
const ribbon=document.createElement('div');ribbon.className='ribbon';
const tabs=document.createElement('nav');tabs.className='ribbon-tabs';
const home=document.createElement('div');home.className='tools';
const insert=document.createElement('div');insert.className='tools';
groupButton(insert,['分页','New page'],()=>nativeTexPreview.hasNativeTextFocus?.()?insertNativePageBreak():structureCommands.newpage(),'newpage');
groupButton(insert,['附录','Appendix'],()=>nativeParagraphFormattingActive()?insertNativeDirective('appendixStart'):structureCommands.appendix(),'appendix');
for(const [kind,zh] of [['theorem','定理'],['proof','证明'],['definition','定义'],['lemma','引理']]){
  groupButton(insert,[zh,theoremNames[kind]],()=>nativeParagraphFormattingActive()
    ?runNativeTextStructure('wrapIn','theoremBlock',{kind}):structureCommands[kind](),kind);
}
groupButton(insert,['图片','Figure'],()=>insertDocumentImage(),'figure');
groupButton(insert,['子图','Subfigure'],()=>nativeParagraphFormattingActive()?insertNativeImages(true):insertSubfigures(editor));
const codeLanguageButton=groupButton(insert,['代码块','Code block'],editCodeBlockLanguage);
async function editCodeBlockLanguage(){
  const native=nativeParagraphFormattingActive();
  if(!native && /^\\begin\{verbatim\*?\}/.test(editor.getAttributes('codeBlock').listingSource??''))return editor.commands.focus();
  const language=await askText(t('代码语言，例如 Python、Java 或 C++','Code language, e.g. Python, Java or C++'),editor.getAttributes('codeBlock').language??'');
  if(language===null || (language && !/^[A-Za-z0-9+_-]+$/.test(language))) return;
  if(native){
    const block=editor.schema.nodes.codeBlock.create({language:language||null});
    const latex=serialize(block.toJSON()).trimEnd();
    const text=nativeTexPreview.verifiedTextRange()?.[0]?.paragraph.source??source();
    const eol=parseDocument(text,{fragment:projectFileKind==='tex'})?.eol??'\n';
    // Native insertion verifies the parsed node against its authored source.
    // Include the listing wrapper and its line endings in that node's metadata.
    const [parsed]=importBlocks(latex.replaceAll('\n',eol));
    const result=insertNativeDocumentBlock(editor.schema.nodeFromJSON(parsed),latex);
    if(result)nativeTexPreview.refocusTextInput();
    return result;
  }
  if(editor.isActive('codeBlock')) editor.chain().focus().updateAttributes('codeBlock',{language:language||null,dialect:null}).run();
  else editor.chain().focus().setCodeBlock({language:language||null}).run();
}
groupButton(insert,['CircuiTikZ','CircuiTikZ'],()=>{
  try{
    const drawing=betaDrawingTarget();
    if(desktopFolio?.active&&!drawing)return;
    const nativeDocument=!drawing&&nativeParagraphFormattingActive()?editor.state.doc:null;
    const editorEl=document.querySelector('.document-page .ProseMirror');
    const textwidthCm=editorEl?editorEl.clientWidth*2.54/96:15;
    const tikz=new TikzEditor({getTextwidthCm:()=>textwidthCm});
    tikz.open(code=>{
      if(!code)return;
      if(drawing||desktopFolio?.active){
        if(!drawing?.insert(code,'',true))refuseStandaloneWriteback(t('未能插入电路图，请核对正文光标与主文件的 circuitikz 宏包。','Check the document caret and the main file’s circuitikz package.'));
      }else if(nativeDocument){
        if(editor.state.doc!==nativeDocument||!insertNativeDrawing(code))refuseStandaloneWriteback(t('文档已更新，请重新执行操作。','The document changed. Repeat the action.'));
      }else editor.chain().focus().insertContent({type:'documentImage',attrs:{tikzSource:code,tikzEditor:'circuit',centered:true,align:'center'}}).run();
    });
  }catch(error){ console.error(error); alert('CircuiTikZ editor failed: '+(error?.message||error)); }
});
const tikzButton=groupButton(insert,['TikZ','TikZ'],()=>{
  try{
    const drawing=betaDrawingTarget();
    if(desktopFolio?.active&&!drawing)return;
    const nativeDocument=!drawing&&nativeParagraphFormattingActive()?editor.state.doc:null;
    openTikzStudio({
      onInsert:payload=>insertTikzStudioBlock(payload,nativeDocument,drawing),
    });
  }catch(error){ console.error(error); alert('TikZ editor failed: '+(error?.message||error)); }
});
import { installMathFloatToolbar } from './ui/math-float-toolbar.js';
import { installFolioTextToolbar } from './ui/folio-text-toolbar.mjs';
import { xeTextToolbar } from './ui/xe-text-toolbar.mjs';
import { installTextFloatToolbar } from './ui/text-float-toolbar.js';
const files=header.querySelector('.tools');
const attachFolder=groupButton(files,['关联资源目录','Attach asset folder'],()=>{
  const picker=document.createElement('input');
  picker.type='file';picker.webkitdirectory=true;
  picker.addEventListener('change',()=>{
    for(const file of picker.files) {
      const path=file.webkitRelativePath.split('/').slice(1).join('/');
      if(safeProjectPath(path))rememberAsset(path,file);
    }
  },{once:true});
  picker.click();
});
attachFolder.dataset.tool='assets';
for(const control of [...tools.children]) {
  (control.hasAttribute('data-home') || control.tagName==='SELECT' || ['↶','↷','B','I','U','H'].includes(control.textContent)?home:insert).append(control);
}
const modulesGroup=document.createElement('div');modulesGroup.className='tools';modulesGroup.id='modules-panel';
function moduleDrawing(context,record){
  if(sourceView.hidden&&context.generation===documentGeneration&&currentDocumentText()===context.text){
    const matches=nativeDrawingTargets(tikzDrawingRanges).filter(target=>target.text===context.text&&
      target.path===context.path&&target.from===record.from&&target.to===record.to);
    if(matches.length===1)return matches[0];
  }
}
function projectDefinitionSource(path){
  const file=projectExplorer?.model?.files?.get(path);
  if(!file||file.missing)return null;
  if(file.draft!=null)return file.draft;
  try{return file.bytes&&new TextDecoder('utf-8',{fatal:true}).decode(file.bytes);}
  catch{return null;}
}

const documentModuleSource={
  read(){
    const project=projectExplorer?.model;
    const file=project?.file(sourceView.hidden&&projectDocument.composition?.rootId||project.activeFileId);
    return {
      text:projectFileKind==='bib'?'':currentDocumentText(),
      generation:documentGeneration,
      path:file?.path??filename,
      fragment:Boolean(project&&projectFileKind==='tex'),
      readFile:project?projectDefinitionSource:undefined,
      engine:activeEngine,
      assets:project?[...project.files.values()].filter(item=>!item.missing).map(item=>item.path):projectAssets().map(([path])=>path),
    };
  },
  hasDrawing:(context,record)=>Boolean(moduleDrawing(context,record)),
  openDrawing(context,record){
    const drawing=moduleDrawing(context,record);
    if(!drawing)return false;
    if(nativeOnlyAcceptance())editNativeDrawing(drawing.position);
    else return editTikzVisual(editor,drawing.position);
    return true;
  },
  commit(context,edited,documentWide=false){
    if(context.generation!==documentGeneration||currentDocumentText()!==context.text||
        sourceView.composing||editor.view.composing)return false;
    if(desktopFolio?.active||!documentWide)return applyMetadataEdit(context.text,edited);
    if(projectDocument.composition)return editIncludeSource(text=>text===context.text?edited.draft:text,projectDocument.composition.rootId);
    const fromDocument=sourceView.hidden;
    if(fromDocument)setSourceMode(true,{focus:false});
    if(sourceView.hidden)return false;
    const current=sourceView.value===context.text;
    if(current){sourceView.applyChanges([edited.change]);sourceView.flush();}
    if(fromDocument)setSourceMode(false,{focus:false});
    return current&&currentDocumentText()===edited.draft;
  },
  openSource(context,from,to){
    if(context.generation!==documentGeneration||currentDocumentText()!==context.text)return;
    if(desktopFolio?.active)return desktopFolio.command(desktopFolio.state?.xe?'moduleRange':'moduleSource',{before:context.text,from,to});
    setSourceMode(true);
    if(!sourceView.hidden)sourceView.select(from,to);
  },
};
const bibliographyManager=installBibliographyManager({
  read:readBibliographyManager,commit:commitBibliographyManager,
  commitInline(context,draft){
    if(context.project!==projectExplorer.model||projectExplorer.busy)return false;
    const [change]=textPatch(context.text,draft);
    return !change||documentModuleSource.commit(context,{draft,change},true);
  },
});
const moduleManagers=[
  installPackageManager(documentModuleSource),
  installDocumentSetup(documentModuleSource,surface=>{toolbarController.show();selectGroup(surface);}),
  installDefinitionsModule(documentModuleSource),
  bibliographyManager,
  installReferenceManager(documentModuleSource),
  installResourceManager(documentModuleSource),
  installObjectManager(documentModuleSource),
];
for(const {id,labels,icon:glyph,show} of moduleManagers){
  const control=groupButton(modulesGroup,labels,()=>{
    if(!desktopFolio?.active||desktopFolio.finish())show();
  });
  control.dataset.uiControl='button';
  control.dataset.uiButton='text';
  control.classList.add('icon-button');
  control.prepend(icon(glyph));
  control.setAttribute('aria-haspopup','dialog');
  control.setAttribute('aria-controls',id);
}
const groups={files,home,insert,layout:layoutGroup,table:tableGroup,format:formatGroup,reference:referenceGroup,math:mathGroup,modules:modulesGroup};
headerFooterPanel=installHeaderFooterPanel({
  readState:()=>readPageFurniture(projectFileKind==='tex'?projectLayoutPreamble(projectExplorer?.model,documentParts.start,activeEngine):documentParts.start,'',activeEngine),
  onChange:applyFurnitureState,
});
headerFooterPanel.refresh();
imagePanel=installImagePanel({
  getFolio:()=>desktopFolio,
  getSpacing:()=>desktopFolio?.state?.picture?.spacing??readImageSpacing(documentParts.start),
  onSpacing:spacing=>desktopFolio?.active?desktopFolio.command('imagePatch',{spacing}):updateImageSpacing(spacing),
  onReplace:()=>{
    if(desktopFolio?.active)return desktopFolio.command('replace');
    if(imageSelection===null)return;
    if(!nativeOnlyAcceptance())return replaceLocalImage(editor,imageSelection);
    const target=nativeDrawingTargets(rasterDrawingRanges).find(drawing=>drawing.position===imageSelection);
    if(target)return insertNativeImages(false,target);
  },
  onCrop:()=>{
    if(desktopFolio?.active)return desktopFolio.command('cropImage');
    if(imageSelection!==null)startImageCrop(editor,imageSelection);
  },
  onGroup:()=>desktopFolio?.active?desktopFolio.command('groupPictures'):groupSelectedImages(),
  onUngroup:()=>desktopFolio?.active?desktopFolio.command('groupPictures'):ungroupSelectedImages(),
  onInsertFigure:()=>desktopFolio?.active?desktopFolio.command('addSubfigure'):insertSubfigureImage(editor),
  onUpdate:patch=>desktopFolio?.active?desktopFolio.command('imagePatch',patch):updateSelectedImageAttrs(patch),
});
groups.image=imagePanel.panel;
let subfigurePanel=null;
subfigurePanel=installSubfigurePanel({onUpdate:patch=>updateSelectedSubfigureAttrs(patch),onUngroup:ungroupSelectedImages});
groups.subfigure=subfigurePanel.panel;
groups.headerFooter=headerFooterPanel.panel;
imagePanel.setSpacing(readImageSpacing(documentParts.start));
const captions={files:['文件','File'],home:['主页','Home'],insert:['插入','Insert'],layout:['布局','Layout'],table:['表格','Table'],format:['格式','Format'],reference:['引用','Reference'],math:['数学','Math'],modules:['模块','Modules'],headerFooter:['页眉页脚','Header & Footer'],image:['图片','Image'],subfigure:['子图','Subfigure']};
const language=document.querySelector('#language');
const fontFamilyControl=home.querySelector('[data-format-attribute="fontFamily"]');
const fontSizeControl=home.querySelector('[data-format-attribute="fontSize"]');
const colorControl=home.querySelector('.color-control');
const clipboard=createClipboard(editor,{getGeneration:()=>documentGeneration,getField:activeMath,getSource:()=>sourceView.editorView,
  getNative:()=>nativeTexPreview?.clipboardSelection?.()});
let clipboardStatusTimer;
function reportClipboardError(error){
  const status=document.querySelector('#status');
  status.hidden=false;
  status.textContent=error?.message??t('剪贴板操作失败','Clipboard operation failed');
  clearTimeout(clipboardStatusTimer);
  clipboardStatusTimer=setTimeout(()=>{status.hidden=true;},4000);
}
const textOnly = callback => (...args) => activeMath() ? false : callback(...args);
function changeFontSize(direction) {
  if (activeMath()) return false;
  const sizes=[8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72];
  const current=Number.parseFloat(selectionTypography(editor).fontSize)||10;
  const next=direction>0
    ? sizes.find(size => size>current+0.01)
    : [...sizes].reverse().find(size => size<current-0.01);
  if (!next) return false;
  return applyTextStyle({fontSize:next+'pt'});
}
function applyNativeFormatPainter({marks,textStyle,paragraph:attributes}){
  if(!nativeTexPreview.hasNativeTextFocus?.())return null;
  const range=nativeTexPreview.verifiedTextRange();
  if(!range)return false;
  const [first,last]=range,{paragraph}=first;
  if(first===last||paragraph!==last.paragraph||paragraph.heading||paragraph.container||paragraph.tableCell||
    paragraph.parts.some(part=>!['text','math'].includes(part.kind)))return false;
  const target=nativeProsePosition(paragraph,first.local,last.local);
  if(!target)return false;
  const {state}=editor,{from,to,match}=target.range;
  const {schema}=state,{source}=paragraph;
  let owner=null;
  forEachNativeDocumentBlock('paragraph',(node,position,block,_path,text,base)=>{
    if(position===match.offset&&block?.count===1&&text===source&&block.raw.trim()===serialize(node.toJSON()).trim())
      owner={position,from:base+block.from+block.raw.length-block.raw.trimStart().length,
        to:base+block.from+block.raw.trimEnd().length};
  });
  if(!owner)return false;
  const captured=marks.map(({name,attrs})=>schema.marks[name].create({...attrs,...(name==='boxed'&&{boxId:null})}));
  if(Object.keys(textStyle).length)captured.push(schema.marks.textStyle.create(textStyle));
  const tr=state.tr;
  state.doc.nodesBetween(from,to,(node,position)=>{
    if(!node.isText)return true;
    const start=Math.max(from,position),end=Math.min(to,position+node.nodeSize);
    tr.removeMark(start,end);
    for(const mark of captured)tr.addMark(start,end,mark);
  });
  const node=tr.doc.nodeAt(owner.position);
  tr.setNodeMarkup(owner.position,undefined,{...node.attrs,...attributes});
  if(tr.doc.eq(state.doc))return true;
  const insert=serialize(tr.doc.nodeAt(owner.position).toJSON()).trim();
  const [verified,...rest]=importBlocks(insert);
  if(!verified||rest.length||!schema.nodeFromJSON(verified).eq(tr.doc.nodeAt(owner.position)))return false;
  let change={from:owner.from,to:owner.to,insert};
  let draft=source.slice(0,change.from)+insert+source.slice(change.to);
  const {composition,project,file}=target,rootId=composition?.rootId;
  const root=composition&&rootId!==file.id?project.file(rootId).draft:source;
  const dependency=nativePackagePatch(root,insert);
  if(dependency===false)return false;
  if(composition){
    const drafts=new Map([[file.id,draft]]);
    if(dependency){
      const prior=drafts.get(rootId)??root;
      drafts.set(rootId,prior.slice(0,dependency.from)+dependency.insert+prior.slice(dependency.to));
    }
    return dispatchNativeProjectChange(state,tr,project,drafts);
  }
  if(dependency){
    draft=draft.slice(0,dependency.from)+dependency.insert+draft.slice(dependency.to);
    [change]=textPatch(source,draft);
  }
  const projected=sourceProjection(draft,tr.doc.toJSON(),{fragment:projectFileKind==='tex'});
  return Boolean(projected&&dispatchNativeParagraphChange(state,tr,source,draft,change,projected));
}
function openHighlightPalette(anchor){
  if(activeMath())return;
  const current=editor.getAttributes('textStyle');
  openColorPalette({
    anchor,
    value:current.backgroundColor??'',
    allowAuto:true,
    autoLabel:['无突出显示','No highlight'],
    autoTitle:['移除突出显示','Remove highlight'],
    onPick:(hex,name)=>applyTextStyle({backgroundColor:hex,backgroundColorName:name??null,
      backgroundColorCommand:'soul',backgroundColorDefinedName:null}),
    onAuto:()=>applyTextStyle({backgroundColor:null,backgroundColorName:null,
      backgroundColorCommand:null,backgroundColorDefinedName:null}),
  });
}
const homeActions={
  copy:()=>clipboard.copy().catch(reportClipboardError),
  cut:()=>clipboard.cut().catch(reportClipboardError),
  paste:mode=>clipboard.paste(mode).catch(reportClipboardError),
  formatPainter:event=>formatPainter?.activate(event),
  undo:undoDocument,
  redo:redoDocument,
  bold:textOnly(withNativeTextCommand('toggleBold',()=>editor.chain().focus().toggleBold().run())),
  italic:textOnly(withNativeTextCommand('toggleItalic',()=>editor.chain().focus().toggleItalic().run())),
  underline:textOnly(withNativeTextCommand('toggleUnderline',()=>editor.chain().focus().toggleMark('underline').run())),
  underlineStyle:textOnly(style=>editor.chain().focus().setMark('underline',{style}).run()),
  strike:textOnly(withNativeTextCommand('toggleStrike',()=>editor.chain().focus().toggleStrike().run())),
  subscript:textOnly(withNativeTextCommand('toggleSubscript',()=>editor.chain().focus().toggleMark('subscript').run())),
  superscript:textOnly(withNativeTextCommand('toggleSuperscript',()=>editor.chain().focus().toggleMark('superscript').run())),
  clearFormatting:textOnly(withNativeTextCommand('clearFormatting',()=>editor.chain().focus().unsetAllMarks().run())),
  characterBorder:textOnly(withNativeTextCommand('toggleBox',()=>spaceOverlay.toggleBox())),
  fontGrow:textOnly(()=>changeFontSize(1)),
  fontShrink:textOnly(()=>changeFontSize(-1)),
  highlight:textOnly(event=>openHighlightPalette(event?.currentTarget??event?.target)),
  circled:textOnly(withNativeTextCommand('toggleCircled',()=>editor.chain().focus().toggleMark('circled').run())),
  bullets:withNativeTextCommand('toggleBulletList',()=>editor.chain().focus().toggleBulletList().run()),
  numbering:withNativeTextCommand('toggleOrderedList',()=>editor.chain().focus().toggleOrderedList().run()),
  bulletStyle:marker=>setListStyle(marker),
  numberStyle:style=>setListStyle(style),
  indentDecrease:()=>indentSelectedParagraph(-1),
  indentIncrease:()=>indentSelectedParagraph(1),
  alignLeft:withNativeTextCommand('alignLeft',()=>setParagraphAlignment('left')),
  alignCenter:withNativeTextCommand('alignCenter',()=>setParagraphAlignment('center')),
  alignRight:withNativeTextCommand('alignRight',()=>setParagraphAlignment('right')),
  alignJustify:()=>nativeParagraphFormattingActive()?runNativeTextCommand('alignJustify'):setParagraphAlignment('justify'),
  lineSpacing:value=>updateSelectedParagraphs({lineSpacing:value&&value!==1?value:null}),
  paragraphSpacing:(before,after)=>updateSelectedParagraphs({spaceBefore:before??null,spaceAfter:after??null}),
  paragraphShading:color=>updateSelectedParagraphs({shading:color??null}),
  paragraphBorder:()=>{
    const position=selectedParagraphPositions()[0];
    const border=Boolean(position!==undefined && editor.state.doc.nodeAt(position)?.attrs.border);
    return updateSelectedParagraphs({border:!border});
  },
  sort:mode=>sortParagraphs(mode),
  formattingMarks:()=>{
    config.updateInterface({formattingMarks:!config.value.interface.formattingMarks});
    updateEditorDisplayPreferences();
    syncHomeToolbar();
  },
  style:preset=>{
    const level=Number(typeof preset==='number'?preset:preset?.level??0);
    if(!level)return editor.chain().focus().setParagraph().run();
    const command=typeof preset==='object'?preset?.command??null:null;
    return editor.chain().focus().setHeading({level,command:null}).updateAttributes('heading',{command}).run();
  },
  find:documentFind.show,
};
// Split-button options already own their typed arguments. Route those
// callbacks without replaying a command on the parked ProseMirror view.
for(const name of ['paste','strike','underlineStyle','bulletStyle','numberStyle','lineSpacing',
                    'paragraphSpacing','paragraphShading','sort']){
  const normal=homeActions[name];
  homeActions[name]=(...args)=>{
    if(!desktopFolio?.active)return normal(...args);
    desktopFolio.command(name,name==='paragraphSpacing'?args:args[0]);
  };
}
homeRibbon=buildHomeRibbon(home,{documentClass:documentClassFromSource(documentParts.start),actions:homeActions});
formatPainter=installFormatPainter(editor,{button:homeRibbon.refs.formatPainter,getField:activeMath,
  prepareCapture:()=>!nativeTexPreview.hasNativeTextFocus?.()||nativeTexPreview.useTextSelection(),
  applyNative:applyNativeFormatPainter});
if (fontFamilyControl) homeRibbon.slots.font.prepend(fontFamilyControl);
if (fontSizeControl) homeRibbon.slots.font.insertBefore(fontSizeControl,fontFamilyControl?.nextSibling??homeRibbon.slots.font.firstChild);
if (colorControl) homeRibbon.slots.color.append(colorControl);
// styleSelect 槽已移除：headingMenu 仅由源码模式工具栏使用。
homeRibbon.refs.find.dataset.shortcut='editor.find';
function syncHomeToolbar() {
  if (!sourceView.hidden||desktopFolio?.active) return;
  const pressed=(control,value)=>control?.setAttribute('aria-pressed',String(Boolean(value)));
  pressed(homeRibbon.refs.bold,editor.isActive('bold'));
  pressed(homeRibbon.refs.italic,editor.isActive('italic'));
  pressed(homeRibbon.refs.underline,editor.isActive('underline'));
  pressed(homeRibbon.refs.strike,editor.isActive('strike'));
  pressed(homeRibbon.refs.subscript,editor.isActive('subscript'));
  pressed(homeRibbon.refs.superscript,editor.isActive('superscript'));
  pressed(homeRibbon.refs.highlight,Boolean(editor.getAttributes('textStyle').backgroundColor));
  const textBlocked=Boolean(activeMath());
  for (const name of ['bold','italic','underline','strike','subscript','superscript','clearFormatting','characterBorder','highlight','fontGrow','fontShrink']) {
    if (homeRibbon.refs[name]) homeRibbon.refs[name].disabled=textBlocked;
  }
  pressed(homeRibbon.refs.bullets,editor.isActive('bulletList'));
  pressed(homeRibbon.refs.numbering,editor.isActive('orderedList'));
  pressed(homeRibbon.refs.formattingMarks,config.value.interface.formattingMarks);
  const align=editor.getAttributes('paragraph').align??'justify';
  for (const key of ['left','center','right','justify']) pressed(homeRibbon.refs.align[key],align===key);
  pressed(homeRibbon.refs.shading,Boolean(editor.getAttributes('paragraph').shading));
  pressed(homeRibbon.refs.border,Boolean(editor.getAttributes('paragraph').border));
  const heading=editor.getAttributes('heading');
  const activeStyle=activeStyleKey(heading,homeRibbon.refs.stylePresets??[]);
  for (const [key,control] of homeRibbon.refs.styles) pressed(control,key===activeStyle);
}
editor.on('transaction',syncHomeToolbar);
document.addEventListener('focusin',()=>{ if(sourceView.hidden) syncHomeToolbar(); },true);
document.addEventListener('focusout',()=>{ if(sourceView.hidden) setTimeout(syncHomeToolbar,0); },true);
syncHomeToolbar();
const importConfig=groupButton(files,['导入 YAML','Import YAML'],()=>{
  const picker=document.createElement('input');
  picker.type='file';
  picker.accept='.yaml,.yml,application/yaml,text/yaml';
  picker.addEventListener('change',async()=>{
    const file=picker.files[0];
    if (!file) return;
    const status=document.querySelector('#status');
    try {
      config.importYaml(await file.text());
      applyImportedPreferences();
      status.textContent=t('已应用 YAML 配置','YAML settings applied');
    } catch (error) {
      status.textContent=t('无法读取 YAML 配置','Could not load YAML settings')+' · '+error.message;
    }
    status.hidden=false;
  },{once:true});
  picker.click();
});
importConfig.hidden=true;
const exportConfig=groupButton(files,['导出 YAML','Export YAML'],()=>{
  saveZoom();
  const url=URL.createObjectURL(new Blob([config.exportYaml()],{type:'application/yaml;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='config.yaml';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
exportConfig.hidden=true;
let saveAllControl;
for(const [action,labels,run] of [
  ['new',['新建文档','New document'],()=>newDocument()],
  ['templates',['模板','Templates'],()=>startPage.show({library:true})],
  ['save',['保存','Save'],()=>saveDocument()],
  ['saveAll',['全部保存','Save all'],()=>saveDocument(false,{all:true})],
  ['close',['关闭文档','Close document'],()=>closeDocument()],
]){
  const control=groupButton(files,labels,run);
  control.dataset.documentAction=action;
  if(action==='saveAll'){
    saveAllControl=control;
    control.id='project-save';
  }
  if(action==='close')control.id='project-close';
  if(action==='templates'){
    control.setAttribute('aria-haspopup','dialog');
    control.setAttribute('aria-controls','start-page');
  }
}
const historyControl=groupButton(files,['版本历史','Version history'],()=>{
  if(sharedDocument)showSharedHistory(sharedDocument,filename,reportFileError);
});
historyControl.dataset.documentAction='history';
historyControl.hidden=true;
const saveAsControl=groupButton(files,['另存为','Save as'],()=>saveDocument(true));
saveAsControl.dataset.tool='saveAs';
const startPageControl=groupButton(files,['启动页','Start page'],()=>startPage?.show());
startPageControl.id='open-start-page';
startPageControl.dataset.documentAction='startPage';
const exportPdfControl=files.querySelector('#native-tex-export');
if(exportPdfControl)startPageControl.after(exportPdfControl);
startPageControl.setAttribute('aria-haspopup','dialog');
startPageControl.setAttribute('aria-controls','start-page');
const configurableFileTools=new Map([...files.querySelectorAll('[data-tool]')].map(control=>[control.dataset.tool,control]));
const fileGroups=installFileRibbon(files);
let releaseFileNavigation;
function updateFileTools() {
  const order=config.value.interface.toolbar;
  saveAllControl.hidden=!projectExplorer?.active;
  for (const [name,control] of configurableFileTools) control.hidden=name==='language'||!order.includes(name);
  for (const name of order) {
    const control=configurableFileTools.get(name);
    if (control && !control.hidden) control.parentElement.append(control);
  }
  for (const group of fileGroups) group.section.hidden=!group.body.querySelector('.ribbon-command-grid > :not([hidden])');
  files.refreshLayout({remeasure:true});
  releaseFileNavigation?.();
  releaseFileNavigation=installRovingFocus(files,{onActivate:control=>control.click()});
}
function applyImportedPreferences() {
  applyWorkspaceAppearance();
  scheduleEngine();
  clearTimeout(zoomSaveTimer);
  language.value=configuredLanguage();
  typesetPagination?.setTableContinuation(config.value.interface.continuedTables);
  desktopFolio?.command('continuedTables',config.value.interface.continuedTables);
  theme.set(config.value.interface.theme);
  documentZoom=config.value.interface.zoom;syncViewZoom();
  updateEditorDisplayPreferences();
  configureCodeAssist();
  const { smartFences }=config.value.editing;
  configureMathFences(smartFences);
  for (const field of paper.querySelectorAll('math-field')) field.smartFence=smartFences;
  sourceView.configure();
  shortcutPriority.refresh();
  toolbarController.refresh();
  updateFileTools();
  updateLanguage();
}
function updateShortcutHints() {
  const display={ctrl:'Ctrl',meta:'Meta',alt:'Alt',shift:'Shift',equal:'=',plus:'+',minus:'−'};
  const format=stroke=>stroke.split('+').map(key=>display[key] ?? key.toUpperCase()).join('+');
  for (const control of ribbon.querySelectorAll('[data-shortcut]')) {
    const [scope,command]=control.dataset.shortcut.split('.');
    const binding=config.bindings.scopes.get(scope)?.find(entry=>entry.command===command);
    control.dataset.tooltipZh=control.dataset.tooltipBaseZh??control.dataset.tooltipZh??'';
    control.dataset.tooltipEn=control.dataset.tooltipBaseEn??control.dataset.tooltipEn??'';
    if (!binding) {
      delete control.dataset.tooltipShortcut;
      continue;
    }
    const shortcut=[binding.first,binding.second].filter(Boolean).map(format).join(' ');
    control.dataset.tooltipShortcut=shortcut;
    control.dataset.tooltipZh+=' · '+shortcut;
    control.dataset.tooltipEn+=' · '+shortcut;
  }
}
language.value=configuredLanguage();
function updateLanguage() {
  setLanguage(language.value);
  document.documentElement.lang=getLanguage();
  localize(document);
  startPage?.relocalize();
  shortcutPriority.relocalize();
  nativeTexPreview?.relocalize();
  desktopFolio?.relocalize();
  if(desktopFolio?.active)desktopFolio.command('locale',getLanguage());
  for(const tab of tabs.children)tab.textContent=t(captions[tab.dataset.group][0],captions[tab.dataset.group][1]);
  completion.localize();
  headingMenu.setAttribute('aria-label',t('段落样式','Paragraph style'));
  const styleLabels=[['正文','Normal'],['标题 1','Heading 1'],['标题 2','Heading 2'],['标题 3','Heading 3']];
  [...headingMenu.options].forEach((option,index)=>{if(styleLabels[index])option.text=t(...styleLabels[index]);});
  pagePaper.setAttribute('aria-label',t('纸张','Paper'));
  pageOrientation.replaceChildren(new Option(t('纵向','Portrait'),'portrait'),new Option(t('横向','Landscape'),'landscape'));
  pageOrientation.value=pageSetup.orientation;
  pageOrientation.setAttribute('aria-label',t('方向','Orientation'));
  pageMarginPreset.replaceChildren(
    new Option(t('常规边距','Normal margins'),'normal'),
    new Option(t('窄边距','Narrow margins'),'narrow'),
    new Option(t('宽边距','Wide margins'),'wide'),
    new Option(t('自定义','Custom'),'custom'),
  );
  pageMarginPreset.value=Object.keys(MARGIN_PRESETS).find(key=>MARGIN_PRESETS[key]===pageSetup.margin)??'custom';
  pageMarginPreset.setAttribute('aria-label',t('页边距预设','Margin preset'));
  pageMarginTop.setAttribute('aria-label',t('上边距','Top margin'));
  pageMarginRight.setAttribute('aria-label',t('右边距','Right margin'));
  pageMarginBottom.setAttribute('aria-label',t('下边距','Bottom margin'));
  pageMarginLeft.setAttribute('aria-label',t('左边距','Left margin'));
  tooltips?.setLanguage(language.value);
  scheduleEngine();
  projectExplorer?.relocalize?.();
  documentFind.relocalize();
  documentOutline.relocalize();
  sourceView.relocalize();toolbarController.relocalize();settingsPanel.relocalize();settingsButton.title=t('设置','Settings');settingsButton.setAttribute('aria-label',settingsButton.title);
  for(const panel of Object.values(groups))panel.refreshLayout?.({remeasure:true});
  applyToolbarDescriptions(ribbon);
  updateShortcutHints();
  updateThemeButton();
  updateSourceButton();
  updatePaginationButton();
  updateContinueTablesButton();
  renderMeta();
  updateEnvironment();
  syncHomeToolbar();
  homeRibbon.refreshLayout?.();
  zoom.setAttribute('aria-label',t('文档缩放','Document zoom'));
  zoomOut.title=t('缩小文档','Zoom out');zoomOut.setAttribute('aria-label',zoomOut.title);
  zoomIn.title=t('放大文档','Zoom in');zoomIn.setAttribute('aria-label',zoomIn.title);
  saveProgress.textContent=t('正在保存…','Saving…');
  documentStatus.schedule();
}
let headerFooterMode=false;
function setHeaderFooterMode(active){
  if(active===headerFooterMode)return;
  headerFooterMode=active;
  documentPage.classList.toggle('header-footer-mode',active);
  documentStatus.schedule();
  // Switching an editing mode doesn't change the document or its pagination.
  editor.setEditable(!active,false);
  nativeTexPreview?.setHeaderFooterMode?.(active);
  if(active){
    if(paper.contains(document.activeElement))document.activeElement.blur();
    headerFooterPanel.enter();
  }else headerFooterPanel.leave();
}
function closeHeaderFooter({focus=true}={}){
  if(ribbon.dataset.ribbonPage==='headerFooter')selectGroup('home');
  if(focus&&sourceView.hidden&&!nativeTexPreview?.headerFooterUsesNativePaper?.()){
    editor.commands.focus(undefined,{scrollIntoView:false});
  }
}
documentPage.addEventListener('dblclick',event=>{
  if(!headerFooterMode && !projectExplorer?.active && sourceView.hidden &&
     [documentPage,editor.view.dom,paper].includes(event.target)){
    const {view,state}=editor,tail=state.doc.lastChild;
    const element=tail && view.nodeDOM(state.doc.content.size-tail.nodeSize);
    if(!element?.getBoundingClientRect)return;
    const box=element.getBoundingClientRect(),bounds=view.dom.getBoundingClientRect();
    if(event.clientY<box.bottom || event.clientX<bounds.left || event.clientX>bounds.right)return;
    const line=parseFloat(getComputedStyle(view.dom).lineHeight)*bounds.width/view.dom.offsetWidth;
    if(!(line>0))return;
    const count=Math.max(1,Math.ceil((event.clientY-box.bottom)/line));
    const end=state.doc.content.size,paragraph=state.schema.nodes.paragraph,tr=state.tr;
    if(tail.type===paragraph && !tail.content.size)tr.setNodeAttribute(end-tail.nodeSize,'blankLine',true);
    tr.insert(end,Array.from({length:count},(_,i)=>paragraph.create({blankLine:i<count-1})));
    tr.setSelection(TextSelection.create(tr.doc,tr.doc.content.size-1));
    view.dispatch(tr);view.focus();event.preventDefault();event.stopPropagation();return;
  }
  if(!headerFooterMode||event.target.closest('.document-page-gap'))return;
  const region=event.target.closest('.page-region-guide')?.dataset.region;
  if(region)headerFooterPanel.focusRegion(region);
  else closeHeaderFooter();
},true);
document.addEventListener('keydown',event=>{
  if(!headerFooterMode||event.key!=='Escape'||event.defaultPrevented||event.isComposing)return;
  event.preventDefault();
  closeHeaderFooter();
});
function selectGroup(name) {
  if(desktopFolio?.active&&name==='headerFooter')return desktopFolio.command('furniture');
  if(name==='headerFooter'&&!sourceView.hidden){
    setSourceMode(false,{focus:false});
    if(!sourceView.hidden)return;
  }
  ribbon.dataset.ribbonPage=name;
  for(const [key,panel] of Object.entries(groups)) panel.hidden=key!==name;
  for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.group===name));
  if(!desktopFolio?.active)setHeaderFooterMode(name==='headerFooter');
  groups[name]?.refreshLayout?.();
  tabs.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  if(name==='home')homeRibbon.refreshLayout?.();
}
let tableTabPinned=false,lastTableActive=false;
for(const name of Object.keys(groups)) {
  const tab=document.createElement('button');tab.type='button';tab.dataset.group=name;
  tab.addEventListener('mousedown',event=>event.preventDefault());
  tab.onclick=()=>{toolbarController.show();tableTabPinned=true;selectGroup(name);};
  tabs.append(tab);
}
const imageTab=tabs.querySelector('[data-group=image]');
if(imageTab)imageTab.hidden=true;
const subfigureTab=tabs.querySelector('[data-group=subfigure]');
if(subfigureTab)subfigureTab.hidden=true;
const tableTab=tabs.querySelector('[data-group=table]');
if(tableTab)tableTab.hidden=true;
function syncTableTab(){
  if(!tableTab)return;
  if(desktopFolio?.active)return;
  const active=sourceView.hidden&&editor.isActive('table');
  const entered=active&&!lastTableActive;
  lastTableActive=active;
  tableTab.toggleAttribute('hidden',!active);
  if(active){
    if(entered)tableTabPinned=false;
    syncTableControls();
  }else{
    tableTabPinned=false;
    if(ribbon.dataset.ribbonPage==='table')selectGroup('home');
  }
}
editor.on('selectionUpdate',syncTableTab);
editor.on('transaction',({transaction})=>{if(transaction.selectionSet)syncTableTab();});
function currentImageSelection(){
  const selection=editor.state.selection;
  return selection instanceof NodeSelection&&selection.node.type.name==='documentImage'&&!isCaptionOnlyFigure(selection.node.attrs)
    ? {position:selection.from,node:selection.node} : null;
}
function imageBlocksInSelection(){
  const selection=editor.state.selection;
  if(!sourceView.hidden||selection instanceof NodeSelection||selection.empty)return [];
  const blocks=[];
  editor.state.doc.forEach((node,offset)=>{
    if(node.type.name==='documentImage'&&!isCaptionOnlyFigure(node.attrs)&&offset<selection.to&&offset+node.nodeSize>selection.from)
      blocks.push({node,position:offset});
  });
  return blocks;
}
function selectedImageBlocks(){
  const blocks=imageBlocksInSelection();
  if(blocks.length<2)return [];
  const first=blocks[0].position;
  const last=blocks.at(-1).position+blocks.at(-1).node.nodeSize;
  let valid=true;
  editor.state.doc.forEach((node,offset)=>{
    if(offset<first||offset+node.nodeSize>last||node.type.name==='documentImage')return;
    if(!(node.type.name==='paragraph'&&!node.textContent.trim()))valid=false;
  });
  return valid?blocks:[];
}
function subfiguresAncestor(position){
  const $pos=editor.state.doc.resolve(position);
  for(let depth=$pos.depth;depth>0;depth-=1){
    if($pos.node(depth).type.name==='subfigures')return $pos.before(depth);
  }
  return null;
}
function groupSelectedImages(){
  const blocks=selectedImageBlocks();
  if(blocks.length<2)return false;
  const fallback=(Math.min(0.48,0.94/blocks.length)).toFixed(2)+'\\textwidth';
  const children=blocks.map(({node})=>editor.schema.nodes.documentImage.create({
    ...node.attrs,
    figure:false,wrap:false,figureSource:null,placement:null,fixed:false,
    centered:true,align:'center',height:null,scale:null,
    width:imageWidthPattern.test(String(node.attrs.width??'').trim())?node.attrs.width:fallback,
    pos:/^[tcb]$/.test(node.attrs.pos??'')?node.attrs.pos:'c',
  }));
  const subfigures=editor.schema.nodes.subfigures.create({
    placement:null,fixed:false,caption:null,captionEnabled:false,captionNumbered:true,label:null,
  },children);
  const from=blocks[0].position,to=blocks.at(-1).position+blocks.at(-1).node.nodeSize;
  const transaction=editor.state.tr.replaceWith(from,to,subfigures);
  try{transaction.setSelection(NodeSelection.create(transaction.doc,from));}catch{}
  editor.view.dispatch(transaction.scrollIntoView());
  return true;
}
function ungroupSubfigures(position){
  const node=editor.state.doc.nodeAt(position);
  if(node?.type.name!=='subfigures')return false;
  const source=node.content.content;
  const mainCaption=node.attrs.captionEnabled||node.attrs.caption!=null?node.attrs.caption:null;
  const mainLabel=node.attrs.label??null;
  const images=source.map((child,index)=>{
    const attrs={...child.attrs};
    if(index===source.length-1){
      if(mainCaption!=null&&!(attrs.captionEnabled&&attrs.caption)){attrs.caption=mainCaption;attrs.captionEnabled=true;}
      if(mainLabel&&!attrs.label)attrs.label=mainLabel;
    }
    const figure=Boolean(attrs.captionEnabled||attrs.caption!=null||attrs.label);
    return editor.schema.nodes.documentImage.create({
      ...attrs,figure,wrap:false,figureSource:null,placement:null,fixed:false,centered:true,
    });
  });
  const transaction=editor.state.tr.replaceWith(position,position+node.nodeSize,images);
  try{transaction.setSelection(NodeSelection.create(transaction.doc,position));}catch{}
  editor.view.dispatch(transaction.scrollIntoView());
  return true;
}
function ungroupSelectedImages(){
  const selection=editor.state.selection;
  if(selection instanceof NodeSelection&&selection.node.type.name==='subfigures')return ungroupSubfigures(selection.from);
  const found=currentImageSelection();
  if(found){
    const parent=subfiguresAncestor(found.position);
    if(parent!==null)return ungroupSubfigures(parent);
  }
  return false;
}
function updateSelectedSubfigureAttrs(patch){
  const selection=editor.state.selection;
  if(!(selection instanceof NodeSelection)||selection.node.type.name!=='documentImage')return;
  if(subfiguresAncestor(selection.from)===null)return;
  const current=selection.node;
  const clean=Object.fromEntries(Object.entries(patch).filter(([,value])=>value!==undefined));
  if(Object.entries(clean).every(([key,value])=>current.attrs[key]===value))return;
  editor.view.dispatch(closeHistory(editor.state.tr).setNodeMarkup(selection.from,undefined,{...current.attrs,...clean}));
  const updated=editor.state.doc.nodeAt(selection.from);
  subfigurePanel?.setValues(updated?.type.name==='documentImage'?updated.attrs:null);
}
function syncImageTab({activateRibbon=true}={}){
  if(!imageTab||desktopFolio?.active)return;
  const found=sourceView.hidden ? currentImageSelection() : null;
  imageSelection=found?.position??null;
  const subSel=sourceView.hidden&&editor.state.selection instanceof NodeSelection&&editor.state.selection.node.type.name==='subfigures'?editor.state.selection.node:null;
  const insideSub=found?subfiguresAncestor(found.position)!==null:false;
  const selectedImages=sourceView.hidden && !found && !subSel ? imageBlocksInSelection() : [];
  const multi=selectedImages.length>=2 ? selectedImageBlocks() : [];
  const showSubfigure=Boolean(found&&insideSub);
  const showImage=Boolean(subSel)||Boolean(found&&!insideSub)||selectedImages.length>=2;
  subfigureTab?.toggleAttribute('hidden',!showSubfigure);
  imageTab.toggleAttribute('hidden',!showImage);

  if(showSubfigure){
    subfigurePanel?.setValues(found.node.attrs);
    imagePanel.setGroupMode(false);
    if(activateRibbon&&ribbon.dataset.ribbonPage!=='subfigure'&&ribbon.dataset.ribbonPage!=='headerFooter')selectGroup('subfigure');
    return;
  }
  subfigurePanel?.setValues(null);
  imagePanel.setGroupMode(false);

  if(subSel){
    imagePanel.setMultiSelection(0);
    imagePanel.setValues({...subSel.attrs,figure:true,centered:true,align:'center'});
    imagePanel.setPath(t(subSel.childCount+' 张子图',subSel.childCount+' subfigures'));
    imagePanel.setGroupMode(true);
    imagePanel.setGroupState('ungroup');
    if(activateRibbon&&ribbon.dataset.ribbonPage!=='image' && ribbon.dataset.ribbonPage!=='headerFooter')selectGroup('image');
    return;
  }

  if(found){
    imagePanel.setMultiSelection(0);
    imagePanel.setPath(found.node.attrs.path);
    const figure=editor.view.nodeDOM(found.position);
    const imageElement=figure?.querySelector?.('img');
    const frame=figure?.querySelector?.('.document-image-frame');
    const relativeWidth=/^(\d+(?:\.\d+)?)\\(?:textwidth|linewidth|columnwidth)$/.exec(String(found.node.attrs.width??''));
    const fullWidth=imageElement?.offsetWidth||frame?.clientWidth;
    const textWidth=fullWidth&&relativeWidth&&Number(relativeWidth[1])>0
      ? fullWidth/Number(relativeWidth[1])
      : figure?.closest?.('.ProseMirror')?.clientWidth||editor.view.dom.clientWidth||0;
    imagePanel.setValues(found.node.attrs,{
      naturalWidth:imageElement?.naturalWidth||0,
      naturalHeight:imageElement?.naturalHeight||0,
      textWidth,
    });
    imagePanel.setGroupState('none');
    if(activateRibbon&&ribbon.dataset.ribbonPage!=='image' && ribbon.dataset.ribbonPage!=='headerFooter')selectGroup('image');
  }else if(selectedImages.length>=2){
    imagePanel.setMultiSelection(selectedImages.length);
    imagePanel.setGroupState(multi.length>=2?'group':'none');
    if(activateRibbon&&ribbon.dataset.ribbonPage!=='image' && ribbon.dataset.ribbonPage!=='headerFooter')selectGroup('image');
  }else{
    imagePanel.setMultiSelection(0);
    imagePanel.setGroupState('none');
    if(activateRibbon&&(ribbon.dataset.ribbonPage==='image'||ribbon.dataset.ribbonPage==='subfigure'))selectGroup('home');
  }
}
editor.on('selectionUpdate',syncImageTab);
editor.on('transaction',({transaction})=>{if(transaction.selectionSet)syncImageTab();});
ribbon.append(tabs,...Object.values(groups));header.append(ribbon);tools.remove();
installCommandRibbons({insert,format:formatGroup,reference:referenceGroup,math:mathGroup,table:tableGroup,tableStyles});
const syncFolioLinks=installFolioLinks(referenceGroup,t);
sourceToolbar = installSourceToolbar({groups,source:sourceView,rich:paper,heading:headingMenu,
  getFolio:()=>desktopFolio,refs:{...homeRibbon.refs,imagePanel,colorControl,inputFilePicker,language,importConfig,exportConfig,continueTablesButton,
    tableFields:new Map([[tableArrayStretch,'arrayStretch'],[tableFontSize,'fontSize'],[tableScale,'tableScale'],
      [tableRuleWidth,'borderWidth'],[tableTopRule,'topRule'],[tableBottomRule,'bottomRule'],[tableMidRule,'midRuleMode'],
      [tableLeftRule,'leftRule'],[tableRightRule,'rightRule'],[tableMiddleVerticalRule,'middleVerticalRule'],
      [tableVerticalFirstRow,'verticalFirstRow'],[tableCaptionEnabled,'captionEnabled'],[tableCaptionInput,'caption']]),
    layoutLocalColumns,insertColumnsButton,breakColumn,balanceColumns,
    pagePaper,pageOrientation,pageMarginPreset,pageMarginTop,pageMarginRight,pageMarginBottom,pageMarginLeft,
    layoutColumns,columnLengths,layoutBefore,layoutAfter,
    tableCaptionEnabled,tableCaptionInput,tableLeftRule,tableRightRule,tableMiddleVerticalRule,tableVerticalFirstRow,
    tableTopRule,tableBottomRule,tableMidRule,tableRuleWidth,tableArrayStretch,tableFontSize,tableScale,tableFitPage}});
const toolbarController=installFloatingToolbar({header,ribbon,tabs,sourceView,
  room:{open:openCollaboration,close:closeAccountRoom,flush:()=>sharing?.disk?sharing.saveLocal():undefined},
  getAutoHide:()=>sourceView.hidden||desktopFolio?.active?config.value.interface.toolbarAutoHide:config.value.interface.sourceToolbarAutoHide});
const autosave=toolbarController.desktop?.autosave;
autosave?.addEventListener('change',async()=>{
  clearTimeout(autosaveTimer);
  autosaveTarget=null;
  if(!autosave.checked)return;
  autosave.disabled=true;
  try{
    if(!projectExplorer?.model&&!fileHandle && !await saveDocument())return;
    autosaveTarget=projectExplorer?.model??fileHandle;
  }catch(error){reportFileError(String(error.message??error));}
  finally{
    autosave.checked=Boolean(autosaveTarget);
    autosave.disabled=false;
    scheduleDesktopTitle();
  }
});
installMathFloatToolbar({ editor });
const syncFolioTextToolbar=installFolioTextToolbar(()=>desktopFolio);
installTextFloatToolbar({editor,actions:homeActions,applyStyle:applyTextStyle,
  isUnavailable:()=>Boolean(activeMath())||Boolean(nativeTexPreview.hasNativeTextFocus?.())});
function restoreSettingsFocus() {
  // Native dialog focus restoration does not redraw CodeMirror's DOM selection.
  if (sourceView.editorView?.hasFocus) sourceView.focus();
  else if (editor.view.hasFocus()) editor.view.focus();
}
settingsPanel=installSettingsPanel({config,isMac,isWindows,ctexControl,shortcutPriority,onClose:restoreSettingsFocus,getEngine:engineSettingsState,applyEngine:changeEngine,onApply:applyImportedPreferences,onImport:()=>importConfig.click(),onExport:()=>exportConfig.click(),getDocument:()=>{
    if(desktopFolio?.active){
      const setup=desktopFolio.state?.pageSetup;
      if(!setup)return null;
      const {paper,orientation,top,right,bottom,left}=setup;
      return {paper,orientation,margins:{top,right,bottom,left}};
    }
    sourceView.flush();
    return documentParts.start?structuredClone(pageSetup):null;
  },applyDocument:updatePageSetup});
scheduleEngine();
const settingsButton=document.createElement('button');settingsButton.id='settings-open';settingsButton.type='button';settingsButton.append(icon('settings'));settingsButton.onclick=()=>settingsPanel.show();
const narrowStatus=matchMedia('(max-width:540px)');
function positionSettingsButton(){
  if(narrowStatus.matches)statusItems.prepend(settingsButton);
  else footer.insertBefore(settingsButton,documentStatus.metrics);
}
narrowStatus.addEventListener('change',positionSettingsButton);
positionSettingsButton();
// Let the native dialog return focus to the active editor and its selection.
settingsButton.addEventListener('mousedown',event=>{
  if (event.button===0 && (paper.contains(document.activeElement) || sourceView.editorView?.hasFocus)) event.preventDefault();
});
document.addEventListener('lineae-open-settings',()=>settingsPanel.show());
document.addEventListener('lineae-open-outline',()=>projectExplorer.showOutline());
document.addEventListener('lineae-open-includes',()=>projectExplorer.showIncludes());
document.addEventListener('lineae-search-reveal',event=>{
  const {line=1,start=0,length=0}=event.detail||{};
  const select=()=>{
    const doc=sourceView.editorView?.state.doc;
    if(!doc)return;
    const target=Math.max(1,Math.min(Number(line)||1,doc.lines));
    const from=doc.line(target).from+Math.max(0,Number(start)||0);
    sourceView.select(from,from+Math.max(0,Number(length)||0));
    sourceView.focus();
  };
  if(sourceView.hidden){
    setSourceMode(true);
    requestAnimationFrame(select);
  }else select();
});
decorateToolbar(ribbon);
const tooltips=installTooltips(document.body,{document,language:language.value});
for(const control of ribbon.querySelectorAll('button')) if(!control.closest('.ribbon-menu')) control.dataset.rovingItem='';
installRovingFocus(tabs,{initial:1,onActivate:control=>control.click()});
for(const [name,panel] of Object.entries(groups))if(name!=='files')installRovingFocus(panel,{onActivate:control=>control.click()});
const download=document.querySelector('#download');
language.addEventListener('change',()=>{config.updateInterface({language:language.value});updateLanguage();});
function trackSelectionPill(group) {
  let selected;
  function place(resized = false) {
    const button = group.querySelector('button[aria-pressed="true"]');
    if (!button || (!resized && button === selected) || !button.offsetWidth) return;
    const x = button.offsetLeft, end = x + button.offsetWidth;
    const previous = Number.parseFloat(group.style.getPropertyValue('--pill-x'));
    group.dataset.pill = resized || !selected ? 'still' : x >= previous ? 'forward' : 'back';
    group.style.setProperty('--pill-x', x+'px');
    group.style.setProperty('--pill-end', end+'px');
    group.style.setProperty('--pill-y', button.offsetTop+'px');
    group.style.setProperty('--pill-height', button.offsetHeight+'px');
    selected = button;
  }
  const sizes = new ResizeObserver(()=>place(true));
  sizes.observe(group);
  for (const button of group.querySelectorAll('button')) sizes.observe(button);
  new MutationObserver(()=>place()).observe(group,{subtree:true,attributes:true,attributeFilter:['aria-pressed']});
  place(true);
}
updateFileTools();updateLanguage();selectGroup('home');
trackSelectionPill(tabs);
trackSelectionPill(modes);
syncUndoButtons();

installContextMenu(editor, paper, language, message => {
  const status = document.querySelector('#status');
  status.hidden = false;
  status.textContent = message;
},{
  clipboard,ribbon:selectGroup,language:editCodeBlockLanguage,
  canIndent:()=>canIndentList(editor,listItemLevelAt),indent:()=>indentListItem(editor),
  marker:()=>{editor.view.focus();shortcutActions.editor.toggleContextMarker();},
  formula:(name,field)=>{field.focus();runMathShortcut(name,field,{repeat:false});},
});
startPage=installStartPage({
  openRecent:row=>{
    if(row.kind==='project'){
      return resolveRecentProject(row).then(handle=>projectExplorer.openProject(false,null,handle));
    }
    return withDocumentReplacement(async()=>{
      const {file,handle}=await resolveRecentDocument(row);
      await openStandalone(file,handle,true,row.id);
    });
  },
  createDocument:newDocument,
  openFile:requestOpenDocument,
  openProject:()=>projectExplorer.openProject(),
  createProject:(template)=>projectExplorer.openProject('create',template),
  onShow:caption=>{
    toolbarController.desktop?.mountInStartPage(caption);
    updateDesktopTitle();
  },
  onClose:()=>{
    toolbarController.desktop?.mountInStartPage();
    nativeTexPreview.documentModeChanged?.();
    updateDesktopTitle();
  },
});
document.addEventListener('lineae-open-template-library',event=>{
  const base=event.detail?.base??'';
  if(!projectExplorer?.active){startPage.show({library:true});return;}
  startPage.show({library:true,templateTarget:{
    createDocument:async(source,name)=>{
      await projectExplorer.createDocument(base,name,source);
      startPage.finish();
      return true;
    },
  }});
});

if(window.lineaeDesktop)startPage.show({initial:true});
if(desktopEngineToggle()){
  load(DEFAULT_DOCUMENT_SOURCE,false);
  useBlankDocumentSource();
  nativeTexPreview.documentModeChanged?.();
  desktopFolio=installDesktopFolio({
    editDrawing:editBetaDrawing,
    preview:nativeTexPreview,source:sourceView,setSourceMode,t,report:reportFileError,
    onState(state,previous){
      syncFolioLinks(state);
      syncFolioTextToolbar(state);
      imagePanel.syncBeta(state?.xe?null:state,(key,value)=>desktopFolio.command(key,value));
      subfigurePanel.syncBeta(state?.xe?null:state,(key,value)=>desktopFolio.command(key,value));
      if(state?.xe||previous?.xe){
        const foregroundImage=s=>s?.view!=='source'&&!s?.sourceFocused&&s?.picture;
        const picture=foregroundImage(state);
        if(picture!==foregroundImage(previous)||!state||!previous){
          imageTab.hidden=!picture;
          if(picture){
            imagePanel.setMultiSelection(0);
            imagePanel.setGroupMode(false);
            imagePanel.setGroupState(picture.group);
            const px=96/72.27;
            imagePanel.setValues(picture.attrs,{naturalWidth:(picture.viewport?.width??0)*px,
              naturalHeight:(picture.viewport?.height??0)*px,textWidth:picture.measure??0});
            if(!foregroundImage(previous))selectGroup('image');
          }else if(ribbon.dataset.ribbonPage==='image')selectGroup('home');
        }
      }
      if(!state){
        syncImageTab({activateRibbon:false});
        syncViewZoom();
        updateSourceButton();
        syncTableTab();
        updateContinueTablesButton();
        syncUndoButtons();
        return;
      }
      if(!previous){
        projectExplorer?.hidePanels();
        documentFind.hide();
        toolbarController.show();
        selectGroup('home');
      }
      if(!state.xe&&(!previous||!!previous.imageAttrs!==!!state.imageAttrs||!!previous.imageSubfigure!==!!state.imageSubfigure)){
        imageTab.hidden=!state.imageAttrs;
        subfigureTab.hidden=!state.imageSubfigure;
        if(state.imageSubfigure)selectGroup('subfigure');
        else if(state.imageAttrs)selectGroup('image');
        else if(['image','subfigure'].includes(ribbon.dataset.ribbonPage))selectGroup('home');
      }
      if(previous?.view!==state.view)showViewMode(state.view);
      if(state.zoom&&previous?.zoom!==state.zoom)showZoom(state.zoom);
      if(state.table!==previous?.table){
        tableTab.hidden=!state.table;
        if(!state.table&&ribbon.dataset.ribbonPage==='table')selectGroup('home');
      }
      sourceToolbar.refresh();
      if(previous?.page!==state.page||previous?.pages!==state.pages||previous?.view!==state.view)
        documentStatus.schedule();
    },
    async getDocument(engine){
      if(sharedDocument||projectFileKind==='bib'||projectExplorer?.previewKind)
        throw Error(t('请打开本地 TeX 文档。','Open a local TeX document.'));
      const generation=documentGeneration,project=projectExplorer?.model,id=project?.activeFileId;
      const source=sourceView.value;
      const current=()=>generation===documentGeneration&&project===projectExplorer?.model&&id===project?.activeFileId;
      const documentName=()=>filename.split('/').at(-1);
      const data={name:documentName(),filename:documentName,source,current,language:getLanguage(),project:!!project,
        getBindings:()=>config.bindings,getEditing:()=>config.value.editing,typedLigature,
        hidePageMargins:config.value.interface.hidePageMargins,
        setPageMarginsHidden:detail=>document.dispatchEvent(new CustomEvent('lineae-page-space-change',{detail})),
        linkedWordOutlines:config.value.interface.linkedWordOutlines,
        continuedTables:config.value.interface.continuedTables,
        installCodeInput(input,language,cancel){
          installCodeInput(input,language,cancel,config.value.editing.codeBlockAssistance);
        },
        editCode(code,language){
          return promptDialog({title:t('代码块','Code block'),value:code,multiline:true,codeLanguage:language||null,
            codeBlockAssistance:config.value.editing.codeBlockAssistance,suggestions:config.value.interface.suggestions});
        },
        hostShortcut(command,event){
          if(!current()||!desktopFolio?.active)return false;
          if(command==='openTikz'){tikzButton.click();return true;}
          if(command==='leaveFile')return shortcutActions.editor.leaveFile();
          if(!['filePage','open','browse','newDocument','closeDocument','newProject','openProject',
            'toggleFiles','settings','toggleRibbon','managePackages','manageDefinitions','manageBibliography',
            'showOutline','searchProject','shortcutPriority','zoomIn','zoomOut','zoomReset'].includes(command))return false;
          return shortcutActions.global[command]({},event)??true;
        },
        xeTextToolbar,
        // Keyboard events do not bubble out of the embedded editing surface.
        // Route host commands here, without synthesizing a second keystroke.
        globalShortcut(command){
          if(!current()||!desktopFolio.active||!Object.hasOwn(shortcutActions.global,command))return false;
          const invoke=()=>shortcutActions.global[command]({source:false},{repeat:false});
          if(['filePage','settings','toggleRibbon','shortcutPriority','managePackages','manageDefinitions',
              'manageBibliography','toggleFiles','newProject','openProject'].includes(command)){
            invoke();
            return true;
          }
          if(command!=='closeDocument'&&(!project||!['saveAll','closeProject','refreshProject',
              'searchProject','editProjectIncludes','showOutline'].includes(command)))return false;
          void desktopFolio.leave().then(ok=>{if(ok&&current())return invoke();}).catch(reportFileError);
          return true;
        },
        openTikz:()=>{if(current())tikzButton.click();},
        exitFile:()=>{
          if(current()&&desktopFolio.active)void desktopFolio.leave().then(ok=>{
            if(ok&&current())return projectPresentation?.exitFile();
          }).catch(reportFileError);
        },
        zoom:documentZoom,splitZoom,zoomOnCtrlWheel:config.value.interface.zoomOnCtrlWheel,
        sourceFontSize:config.value.interface.sourceFontSize,
        onSourceFontChange(value){
          if(current()&&config.value.interface.sourceFontSize!==value){
            config.updateInterface({sourceFontSize:value});
            sourceView.configure();
          }
        },marks:config.value.interface.formattingMarks};
      // Resolve standalone resources with the same engine as the paper.
      if(!project)return {...data,path:'main.tex',assets:new Map(projectAssets()),bom:standaloneHadBom,
        attachedSnapshot:(text,assets)=>nativeAttachedSnapshot(engine==='xe'||assets.size?text:defaultPaperFor(text),
          [...assets],{filename:documentName(),engine:engine==='xe'?'xelatex':'lualatex'})};
      // The project entry owns the preamble and shipout, even when the
      // editor is on an included chapter. Let TeX resolve the include graph.
      const {path,kind}=project.file(id);
      if(kind!=='tex')throw Error(t('请打开 .tex 文档。','Open a .tex document.'));
      const snapshot=await nativeProjectSnapshot(project,{useModelAssets:true,includeGeneratedInputs:true});
      if(!current()||project.file(id).path!==path||!snapshot.files.some(file=>file.path===path))
        throw Error(t('工程已改变，请重试。','Project changed; retry the preview.'));
      const assets=new Map(),images=new Map(projectAssets());
      for(const file of snapshot.files){
        if(file.path===path)continue;
        assets.set(file.path,new Blob([new Uint8Array(file.bytes)],{type:images.get(file.path)?.type??''}));
      }
      const entry=path===snapshot.mainFile?undefined:{mainFile:snapshot.mainFile,source:snapshot.source,path};
      return {...data,path,assets,entry};
    },
    changed(){
      syncPending=true;
      if(projectExplorer?.active)projectExplorer.changed();
      documentStatus?.schedule();scheduleDesktopTitle();
    },
    asset:async(file,path)=>{
      if(projectExplorer?.active)return persistProjectImage(file,undefined,true);
      rememberAsset(path,file);
      return path;
    },
    save:as=>saveDocument(as),
    replace:action=>action==='open'?requestOpenDocument():newDocument(),
  });
  for(const control of footer.querySelectorAll('#project-toggle,#project-search-toggle')){
    control.addEventListener('click',event=>{
      if(!desktopFolio?.active)return;
      event.preventDefault();
      event.stopImmediatePropagation();
      desktopFolio.leave().then(ok=>{if(ok)control.click();}).catch(reportFileError);
    },true);
  }
}
if(window.lineaeDesktop){
  const desktop=window.lineaeDesktop;
  const nativeActions={
    settings:()=>settingsPanel.show(),
    new:newDocument,
    'new-project':()=>projectExplorer.openProject('create'),
    open:requestOpenDocument,
    'open-project':()=>projectExplorer.openProject(),
    'close-window':()=>leaveDesktop(false),
    quit:()=>leaveDesktop(true),
    save:()=>saveDocument(),
    'save-as':()=>saveDocument(true),
    undo:()=>document.activeElement?.matches('textarea,input[type=text]')?document.execCommand('undo'):undoDocument(),
    redo:()=>document.activeElement?.matches('textarea,input[type=text]')?document.execCommand('redo'):redoDocument(),
    find:()=>!sourceView.hidden&&(!sourceView.split||sourceView.editorView?.hasFocus)?sourceView.find():documentFind.show(),
    document:()=>bodyButton.click(),
    source:()=>sourceButton.click(),
    split:()=>splitButton.click(),
    'toggle-toolbar':()=>toolbarController.button.click(),
    'zoom-in':()=>zoomByKeyboard(10),
    'zoom-out':()=>zoomByKeyboard(-10),
    'actual-size':()=>resetPageZoom(),
    'window-fill':()=>desktop.windowAction('fill'),
    'window-center':()=>desktop.windowAction('center'),
    'window-restore':()=>desktop.windowAction('restore'),
    'window-left':()=>desktop.windowAction('left'),
    'window-right':()=>desktop.windowAction('right'),
    'window-top':()=>desktop.windowAction('top'),
    'window-bottom':()=>desktop.windowAction('bottom'),
  };
  const reportDesktopError=reportFileError;
  function leaveDesktop(quit){
    if(desktopFolio?.active&&!desktopFolio.finish())return Promise.resolve(false);
    return withDocumentReplacement(async()=>{
      if(!await approveDocumentReplacement())return;
      if(quit)await desktop.quitApp();else await desktop.closeWindow();
    });
  }
  desktop.onMenuAction(action=>{
    if(desktopFolio?.active&&!action.startsWith('window-')&&!['close-window','quit','settings','document',
      'source','split','zoom-in','zoom-out','actual-size','toggle-toolbar'].includes(action)){
      if(['undo','redo','find','save','save-as','open','new'].includes(action))desktopFolio.command(action);
      else if(Object.hasOwn(nativeActions,action))desktopFolio.leave().then(ok=>ok&&nativeActions[action]()).catch(reportDesktopError);
      return;
    }
    if(startPage?.busy&&!['close-window','quit'].includes(action))return;
    if(startPage?.open&&!['new','new-project','open','open-project','settings','close-window','quit'].includes(action))return;
    if(Object.hasOwn(nativeActions,action))Promise.resolve().then(nativeActions[action]).catch(reportDesktopError);
  }).catch(reportDesktopError);
  desktop.onCloseRequested(()=>leaveDesktop(false).catch(reportDesktopError)).catch(reportDesktopError);
  installMacWindowShortcuts(window,{isMac:desktop.isMac,run:action=>desktop.windowAction(action).catch(reportDesktopError)});

  let openingFromFinder=false;
  async function openFinderDocuments(){
    if(openingFromFinder)return;
    if(desktopFolio?.active&&!await desktopFolio.leave())return;
    openingFromFinder=true;
    try{
      for(let selected; (selected=await desktop.takeFinderDocument());){
        await withDocumentReplacement(()=>openStandalone(selected.file,selected.handle));
      }
    }catch(error){reportDesktopError(error);}
    finally{openingFromFinder=false;}
  }
  desktop.onFinderOpen(openFinderDocuments).then(openFinderDocuments,reportDesktopError);
  scheduleDesktopTitle();
}

// A shared file has one undo lineage in source coordinates. Rich edits already
// reach CodeMirror through the verified source patches in sourceWriteback.
function sharedHistory(command) {
  if(compositionActive)return true;
  editor.view.domObserver.flush();
  sourceView[command]();
  refreshSharedDocument();
  return true;
}
// Both a new participant and an existing peer can receive a revision
// halfway through an edit to the document delimiters.
function openSharedSource(text,error){
  sourceModeEntry=importedSource;
  sourceModeDoc=editor.state.doc;
  sourceView.open(text);
  sourceView.error(error.message);
  updateSourceButton();
}
function refreshSharedDocument() {
  const text=sourceView.value;
  syncPending=true;
  if(sourceView.hidden){
    try{
      load(text,false,false,{requireDocumentEnd:true,reconcile:true});
    }catch(error){openSharedSource(text,error);}
  }else sourceView.flush();
  syncUndoButtons();
  scheduleEngine();
  scheduleDesktopTitle();
}
function leaveSharedDocument(){
  if(!sharedDocument)return;
  sharedDocument.close();
  sharedDocument=undefined;
  sharing=undefined;
  historyControl.hidden=true;
  sourceView.reset(sourceView.value);
  window.history.replaceState(window.history.state,'',location.pathname+location.search);
  delete document.body.dataset.collaboration;
}

function openCollaboration(token){
  showProjects(token,{
    active:sharing,report:reportFileError,
    local:()=>localFiles(projectExplorer.model,filename,currentDocumentText(),standaloneHadBom,fileHandle,savedSource),
    open:openAccountRoom,leave:closeAccountRoom,history:()=>historyControl.click(),
  });
}
let joiningRoom,accountGeneration=0;
function closeAccountRoom(){
  document.querySelector('#project-sharing')?.close();
  accountGeneration++;
  joiningRoom?.close();
  joiningRoom=undefined;
  if(!sharedDocument)return;
  const clean=sharedDocument.saved && !sharing?.unsaved && !compositionActive && currentDocumentText()===sourceView.value;
  leaveSharedDocument();
  if(clean)loadNewDocument(DEFAULT_DOCUMENT_SOURCE);
  else reportFileError(t('共享已断开，请另存本地副本。','Sharing ended. Save a local copy.'));
}
async function openAccountRoom(token,project,file,uploaded){
  const attempt=++accountGeneration;
  joiningRoom?.close();
  const sameDraft=uploaded&&!projectExplorer.active && uploaded.main===filename &&
    uploaded.files[0].source===currentDocumentText() &&
    uploaded.files.length===projectAssets().length+1 &&
    projectAssets().every(([path,blob],i)=>uploaded.files[i+1].path===path&&uploaded.files[i+1].blob===blob);
  const approved=await withDocumentReplacement(()=>approveDocumentReplacement(!sameDraft));
  if(!approved || attempt!==accountGeneration)return;
  leaveSharedDocument();
  joiningRoom=connectRoom(token,project,file);
  return true;
}
const roomKey=location.hash.match(/^#collab=([a-f0-9]{64})$/);
if(toolbarController.account?.hosted)toolbarController.account.button.click();
else if(roomKey && location.hostname==='127.0.0.1' && !window.lineaeDesktop &&
  document.head.querySelector('meta[name="lineae-room"]')?.content==='link')connectRoom(roomKey[1]);

function connectRoom(token,project,file){
  const generation=documentGeneration, initial=currentDocumentText();
  let cursors,resources,unlock;
  function access(role){
    if(!resources)return;
    resources.role=role;
    historyControl.hidden=role==='viewer';
    if(role==='viewer'&&!unlock){
      const locked=[...paperScrollPane.children,footer,tabs,...Object.values(groups)].filter(el=>!el.inert);
      for(const el of locked)el.inert=true;
      unlock=()=>{for(const el of locked)el.inert=false;unlock=null;};
    }else if(role!=='viewer')unlock?.();
  }
  return joinDocument(token,{
    project:project?.id,file,
    cursor:()=>cursors.cursor(),
    onTick:tick=>resources?.disk?.update(tick),
    receive({peers,assets,role}){
      access(role);
      cursors.receive(peers);
      resources.receive(assets);
    },
    dispose(){cursors?.close();resources?.close();unlock?.();},
    open({name,source:text,eol,role,tick},session){
      joiningRoom=undefined;
      if(documentGeneration!==generation || currentDocumentText()!==initial || compositionActive ||
        projectExplorer.active || replacingDocument)return false;
      if(!sourceView.hidden){sourceView.close();updateSourceButton();}
      fileHandle=null;hasSavedFile=false;standaloneKey=null;standaloneHadBom=false;
      standaloneChoice='auto';preferenceError='';
      startPage?.finish();
      let sourceError;
      try {load(text,true,false,{requireDocumentEnd:true});}
      catch(error){
        sourceError=error;
        clearProjectAssets();
        savedSource=text;
        documentGeneration++;
      }
      filename=name;
      sharedDocument=session;
      sourceView.reset(text,{edit:session.edit,eol});
      if(sourceError)openSharedSource(text,sourceError);
      if(project){
        cursors=sharedCursors(editor,sourceView,session);
        resources=sharing=sharedFiles(token,project,file,reportFileError);
        sharing.saveLocal=verify=>resources.save(session,verify);
        sharing.downloadCopy=()=>resources.download(session);
        sharing.ready=()=>session.synced&&!resources.unsaved;
        resources.disk?.update(tick);
      }
      historyControl.disabled=false;
      historyControl.textContent=t('版本历史','Version history');
      historyControl.hidden=false;
      access(role);
      document.body.dataset.collaboration='connected';
      scheduleEngine();
      syncUndoButtons();
      return true;
    },
    busy:()=>compositionActive,
    catchUp(text){
      if(sourceView.hidden && source()!==sourceView.value)throw new Error('stale');
      const changes=textPatch(sourceView.value.replaceAll('\r\n','\n'),text.replaceAll('\r\n','\n'));
      if(changes.length){
        sourceView.applyRemote(changes);
        refreshSharedDocument();
      }
    },
    apply(changes){
      if(sourceView.hidden && source()!==sourceView.value)throw new Error('stale');
      sourceView.applyRemote(changes);
      refreshSharedDocument();
    },
    connection(offline){
      document.body.dataset.collaboration=offline?'offline':'connected';
      historyControl.textContent=offline?t('离线，正在重连…','Offline, reconnecting…'):t('版本历史','Version history');
      historyControl.disabled=offline;
    },
    stopped(reason){
      joiningRoom=undefined;
      if(reason===403 && sharing===resources && resources && !sharedDocument.unconfirmed &&
          !resources.unsaved && !compositionActive && currentDocumentText()===sourceView.value){
        leaveSharedDocument();
        loadNewDocument(DEFAULT_DOCUMENT_SOURCE);
        reportFileError(t('共享已结束或访问权限已撤销。','Sharing ended or access was revoked.'));
        return;
      }
      if(reason===401 && toolbarController.account?.hosted){
        toolbarController.account.expire();
        toolbarController.account.button.click();
        return;
      }
      document.body.dataset.collaboration='stopped';
      historyControl.textContent=t('同步已停止','Sync stopped');
      historyControl.disabled=true;
      if(reason===507)return reportFileError(t('服务器无法保存，请另存本地副本。','Server save failed. Save a local copy.'));
      reportFileError(new Error(reason==='overlap'
        ? t('修改重叠，已停止同步。请另存当前副本。','Conflicting edits. Sync stopped. Save a local copy.')
        : t('协作连接中断，请另存当前副本。','Sync disconnected. Save a local copy.')));
    },
  });
}
