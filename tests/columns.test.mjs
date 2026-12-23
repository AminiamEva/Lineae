import test from 'node:test';
import assert from 'node:assert/strict';

import {readGlobalColumns, writeGlobalColumns} from '../apps/web/latex/columns.mjs';

test('reads and writes the documentclass twocolumn option', () => {
  assert.equal(readGlobalColumns('\\documentclass[a4paper]{article}'),1);
  assert.equal(readGlobalColumns('\\documentclass[a4paper, twocolumn]{article}'),2);
  assert.match(writeGlobalColumns('\\documentclass[a4paper]{article}',2),/\\documentclass\[a4paper, twocolumn\]\{article\}/);
  assert.match(writeGlobalColumns('\\documentclass[a4paper, twocolumn]{article}',1),/\\documentclass\[a4paper\]\{article\}/);
});

test('the last onecolumn/twocolumn option wins', () => {
  assert.equal(readGlobalColumns('\\documentclass[twocolumn, onecolumn]{article}'),1);
  assert.equal(readGlobalColumns('\\documentclass[onecolumn, twocolumn]{article}'),2);
  assert.equal(readGlobalColumns('\\documentclass[papersize={210mm,297mm}, twocolumn]{article}'),2);
});

test('XeLaTeX and LuaLaTeX stock classes apply twocolumn last regardless of option order',()=>{
  const source='\\documentclass[twocolumn, a4paper, onecolumn]{article}';
  for(const engine of ['xelatex','lualatex']){
    assert.equal(readGlobalColumns(source,engine),2);
    assert.equal(writeGlobalColumns(source,2,engine),source);
    assert.equal(writeGlobalColumns(source,1,engine),'\\documentclass[ a4paper]{article}');
  }
});

test('an already-satisfied column count leaves the source untouched', () => {
  for (const source of [
    '\\documentclass[a4paper, twocolumn]{article}',
    '\\documentclass[twocolumn, oneside]{article}',
    '\\documentclass[twocolumn, twocolumn]{article}',
  ]) assert.equal(writeGlobalColumns(source,2),source);
  for (const source of [
    '\\documentclass[a4paper, onecolumn]{article}',
    '\\documentclass[onecolumn, twocolumn, onecolumn]{article}',
    '\\documentclass[a4paper]{article}',
  ]) assert.equal(writeGlobalColumns(source,1),source);
});

test('writes only the layout option and preserves the other bytes', () => {
  assert.equal(writeGlobalColumns('\\documentclass[a4paper, twocolumn, draft]{article}',1),
    '\\documentclass[a4paper, draft]{article}');
  assert.equal(writeGlobalColumns('\\documentclass[a4paper, onecolumn]{article}',2),
    '\\documentclass[a4paper, twocolumn]{article}');
  assert.equal(writeGlobalColumns('\\documentclass{article}',2),
    '\\documentclass[twocolumn]{article}');
  assert.equal(writeGlobalColumns('\\documentclass[]{article}',2),
    '\\documentclass[twocolumn]{article}');
  assert.equal(writeGlobalColumns('\\documentclass [a4paper] {article}',2),
    '\\documentclass [a4paper, twocolumn] {article}');
  assert.equal(writeGlobalColumns('\\documentclass[a4paper]\r\n{article}',2),
    '\\documentclass[a4paper, twocolumn]\r\n{article}');
  assert.equal(writeGlobalColumns('\\documentclass[ a4paper , pdftex , openbib, ]{article}',2),
    '\\documentclass[ a4paper , pdftex , openbib, twocolumn]{article}');
  assert.equal(writeGlobalColumns('\\documentclass[papersize={210mm,297mm}]{article}',2),
    '\\documentclass[papersize={210mm,297mm}, twocolumn]{article}');
});
