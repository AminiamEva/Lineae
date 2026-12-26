function previewPdf() {
  const stream = value => '<< /Length '+value.length+' >>\nstream\n'+value+'\nendstream';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 120 100] /Resources <<>> /Contents 5 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 120 100] /Resources <<>> /Contents 6 0 R >>',
    stream('1 0 0 rg 0 0 120 100 re f'),
    stream('0 1 0 rg 0 0 120 100 re f'),
  ];
  let text = '%PDF-1.4\n';
  const positions = objects.map((object,index) => {
    const offset=text.length;
    text += (index+1)+' 0 obj\n'+object+'\nendobj\n';
    return String(offset).padStart(10,'0')+' 00000 n \n';
  });
  const xref = text.length;
  return text+'xref\n0 7\n0000000000 65535 f \n'+positions.join('')+
    'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
}
module.exports={previewPdf};
