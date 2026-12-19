import {searchSupportedCommands, supportedCommands} from '/latex/supported-commands.mjs';

const strings = {
  zh: {
    description: '参数', noParameters: '无参数', unknownParameters: '参数支持尚未逐项核对',
    empty: '未找到相关命令。试试命令名或环境名。',
    similar: '相关项', editable: '可交互编辑', render: '仅渲染', source: '源码中编辑',
    insertion: '可插入，支持待核对', all: '所有状态', status: '支持状态',
    figures: '图片', tables: '表格', document: '文档', lists: '列表', text: '文本',
    references: '引用和文件', math: '数学',
    count: (shown, total) => '显示 ' + shown + ' / ' + total + ' 项',
  },
  en: {
    description: 'Parameters', noParameters: 'No parameters', unknownParameters: 'Parameter support has not been verified',
    empty: 'No related commands found. Try a command or environment name.',
    similar: 'Related', editable: 'Visually editable', render: 'Render only', source: 'Edit in Source',
    insertion: 'Insertable · support unverified', all: 'All statuses', status: 'Support status',
    figures: 'Figures', tables: 'Tables', document: 'Document', lists: 'Lists', text: 'Text',
    references: 'References and files', math: 'Math',
    count: (shown, total) => shown + ' of ' + total + ' entries shown',
  },
  ja: {
    description: '引数', noParameters: '引数なし', unknownParameters: '引数の対応状況は未確認',
    empty: '関連するコマンドが見つかりません。コマンド名または環境名を入力してください。',
    similar: '関連項目', editable: '視覚的に編集可能', render: '表示のみ', source: 'ソースで編集',
    insertion: '挿入可能・対応未確認', all: 'すべての状態', status: '対応状況',
    figures: '図', tables: '表', document: '文書', lists: 'リスト', text: 'テキスト',
    references: '参照とファイル', math: '数式',
    count: (shown, total) => total + ' 件中 ' + shown + ' 件を表示',
  },
  fr: {
    description: 'Paramètres', noParameters: 'Aucun paramètre', unknownParameters: 'Prise en charge des paramètres non vérifiée',
    empty: 'Aucune commande associée. Essayez un nom de commande ou d’environnement.',
    similar: 'Associé', editable: 'Éditable visuellement', render: 'Rendu uniquement', source: 'Éditer dans la vue Source',
    insertion: 'Insertion possible · prise en charge non vérifiée', all: 'Tous les états', status: 'Prise en charge',
    figures: 'Figures', tables: 'Tableaux', document: 'Document', lists: 'Listes', text: 'Texte',
    references: 'Références et fichiers', math: 'Mathématiques',
    count: (shown, total) => shown + ' éléments sur ' + total,
  },
  de: {
    description: 'Parameter', noParameters: 'Keine Parameter', unknownParameters: 'Parameterunterstützung noch nicht geprüft',
    empty: 'Keine passenden Befehle gefunden. Suchen Sie nach einem Befehls- oder Umgebungsnamen.',
    similar: 'Ähnlich', editable: 'Visuell bearbeitbar', render: 'Nur Darstellung', source: 'Im Quelltext bearbeiten',
    insertion: 'Einfügbar · Unterstützung ungeprüft', all: 'Alle Status', status: 'Unterstützung',
    figures: 'Abbildungen', tables: 'Tabellen', document: 'Dokument', lists: 'Listen', text: 'Text',
    references: 'Verweise und Dateien', math: 'Mathematik',
    count: (shown, total) => shown + ' von ' + total + ' Einträgen',
  },
};

const notes = new Map([
  ["Edit supported images, captions and labels visually. The layout applies placement options.", ["対応する画像、キャプション、ラベルを視覚的に編集できます。配置指定は組版に反映されます。", "Les images, légendes et étiquettes compatibles sont éditables visuellement. Les options de placement agissent sur la mise en page.", "Unterstützte Bilder, Beschriftungen und Marken sind visuell bearbeitbar. Platzierungsoptionen wirken sich auf das Layout aus."]],
  ["Float near the source position", ["ソース位置の近くに配置", "Flottant près de la position dans le code", "Gleitobjekt nahe der Quelltextposition"]],
  ["Top of the page", ["ページ上部", "Haut de page", "Seitenanfang"]],
  ["Bottom of the page", ["ページ下部", "Bas de page", "Seitenende"]],
  ["Float page", ["フロート専用ページ", "Page de flottants", "Gleitobjektseite"]],
  ["Use ! with h, t, b or p to relax some float constraints", ["h、t、b、p と ! を組み合わせて一部の配置制限を緩和", "Associer ! à h, t, b ou p pour assouplir certaines contraintes", "! mit h, t, b oder p kombinieren, um einige Platzierungsregeln zu lockern"]],
  ["Place at the source position with the float package", ["float パッケージでソース位置に固定", "Placer à la position du code avec le paquet float", "Mit dem Paket float an der Quelltextposition platzieren"]],
  ["Number of wrapped lines", ["回り込む行数", "Nombre de lignes d’habillage", "Anzahl der umfließenden Zeilen"]],
  ["Side and movable placement variants", ["配置する側と移動可能な形式", "Côté et variantes de placement mobile", "Seite und verschiebbare Platzierungsvarianten"]],
  ["Distance into the margin", ["余白への張り出し", "Débord dans la marge", "Überstand in den Rand"]],
  ["Adjustable by resizing", ["ドラッグでサイズ変更", "Ajustable par redimensionnement", "Durch Ziehen anpassbar"]],
  ["Image file in the project", ["プロジェクト内の画像ファイル", "Fichier image du projet", "Bilddatei im Projekt"]],
  ["Image width, adjustable by resizing", ["ドラッグで変更できる画像幅", "Largeur de l’image, ajustable par redimensionnement", "Bildbreite, durch Ziehen anpassbar"]],
  ["graphbox package option", ["graphbox パッケージのオプション", "Option du paquet graphbox", "Option des Pakets graphbox"]],
  ["Other keys depend on package and syntax. Unverified keys stay in Source.", ["その他のキーはパッケージと構文に依存します。未確認のキーはソースに残ります。", "Les autres clés dépendent du paquet et de la syntaxe. Les clés non vérifiées restent dans le code source.", "Weitere Schlüssel hängen vom Paket und der Syntax ab. Ungeprüfte Schlüssel bleiben im Quelltext."]],
  ["Short caption for the list of figures or tables", ["図表一覧用の短いキャプション", "Légende courte pour la liste des figures ou tableaux", "Kurzbeschriftung für das Abbildungs- oder Tabellenverzeichnis"]],
  ["Figure or table caption", ["図表のキャプション", "Légende de figure ou de tableau", "Abbildungs- oder Tabellenbeschriftung"]],
  ["Vertical alignment", ["垂直方向の揃え", "Alignement vertical", "Vertikale Ausrichtung"]],
  ["Common column specifications such as l, c and r", ["l、c、r などの一般的な列指定", "Spécifications de colonne courantes comme l, c et r", "Übliche Spaltenangaben wie l, c und r"]],
  ["Target width", ["指定幅", "Largeur cible", "Zielbreite"]],
  ["Includes stretchable X columns", ["伸縮可能な X 列を含む", "Inclut les colonnes extensibles X", "Umfasst dehnbare X-Spalten"]],
  ["Horizontal alignment", ["水平方向の揃え", "Alignement horizontal", "Horizontale Ausrichtung"]],
  ["Supported column specifications and cells", ["対応する列指定とセル", "Spécifications de colonne et cellules prises en charge", "Unterstützte Spaltenangaben und Zellen"]],
  ["Unnumbered form", ["番号なし", "Forme non numérotée", "Unnummerierte Form"]],
  ["Short title in the contents", ["目次用の短い見出し", "Titre court dans le sommaire", "Kurztitel im Inhaltsverzeichnis"]],
  ["Heading text", ["見出しの本文", "Texte du titre", "Überschriftentext"]],
  ["Text", ["テキスト", "Texte", "Text"]],
  ["Supported enumitem keys include label, start, leftmargin and nosep", ["対応キーの例は label、start、leftmargin、nosep", "Clés enumitem prises en charge, dont label, start, leftmargin et nosep", "Unterstützte enumitem-Schlüssel sind unter anderem label, start, leftmargin und nosep"]],
  ["Optional item label", ["任意の項目ラベル", "Étiquette facultative de l’élément", "Optionale Eintragsmarke"]],
  ["Label key", ["ラベルキー", "Clé de l’étiquette", "Markenschlüssel"]],
  ["Supported citation prefixes and suffixes", ["対応する引用の前置きと後置き", "Notes avant et après la citation prises en charge", "Unterstützte Vor- und Nachbemerkungen zur Quellenangabe"]],
  ["Comma-separated citation keys", ["コンマ区切りの引用キー", "Clés de citation séparées par des virgules", "Kommagetrennte Zitationsschlüssel"]],
  ["Link URL", ["リンク先 URL", "URL du lien", "Link-URL"]],
  ["Link text", ["リンクテキスト", "Texte du lien", "Linktext"]],
  ["Literal relative path within the project", ["プロジェクト内の明示的な相対パス", "Chemin relatif littéral dans le projet", "Wörtlicher relativer Pfad im Projekt"]],
  ["Declare bibliography resources in Source", ["ソースで文献データベースを指定", "Déclarer les ressources bibliographiques dans la vue Source", "Literaturdatenbank im Quelltext angeben"]],
  ["Destination when the package supports named indexes", ["名前付き索引に対応する場合の出力先", "Destination si le paquet gère les index nommés", "Ziel, falls das Paket benannte Register unterstützt"]],
  ["Index entry syntax is preserved in Source", ["索引項目の構文はソースに保持されます", "La syntaxe de l’entrée d’index est conservée dans le code source", "Die Syntax des Registereintrags bleibt im Quelltext erhalten"]],
  ["Index generation requires an external index processor.", ["索引の生成には外部ツールが必要です。", "La génération de l’index nécessite un outil externe.", "Zum Erstellen des Registers ist ein externes Programm erforderlich."]],
  ["Declared glossary or acronym label", ["定義済みの用語または略語のラベル", "Étiquette de terme ou de sigle déclaré", "Marke eines definierten Glossar- oder Abkürzungseintrags"]],
  ["Select a supported glossary type", ["対応する用語集の種類を選択", "Sélectionner un type de glossaire pris en charge", "Unterstützten Glossartyp auswählen"]],
  ["Custom glossary title", ["用語集の任意のタイトル", "Titre personnalisé du glossaire", "Eigener Glossartitel"]],
  ["Optional arguments depend on the acronym package and command variant.", ["任意引数は略語パッケージとコマンドの形式に依存します。", "Les arguments facultatifs dépendent du paquet et de la variante de commande.", "Optionale Argumente hängen vom Abkürzungspaket und der Befehlsvariante ab."]],
  ["Declared acronym label", ["定義済みの略語ラベル", "Étiquette de sigle déclaré", "Marke einer definierten Abkürzung"]],
  ["Package-specific starred form", ["パッケージ固有の星付き形式", "Forme étoilée propre au paquet", "Paketspezifische Sternform"]],
  ["Number of alignment column pairs", ["揃える列の組数", "Nombre de paires de colonnes d’alignement", "Anzahl der Ausrichtungsspaltenpaare"]],
  ["Column alignment", ["列の揃え", "Alignement des colonnes", "Spaltenausrichtung"]],
  ["Numerator", ["分子", "Numérateur", "Zähler"]],
  ["Denominator", ["分母", "Dénominateur", "Nenner"]],
  ["Root index", ["根指数", "Indice de la racine", "Wurzelexponent"]],
  ["Radicand", ["被開平数", "Radicande", "Radikand"]],
  ["Content inside the formula", ["数式内の内容", "Contenu dans la formule", "Inhalt innerhalb der Formel"]],
]);
const noteLanguages = ['ja', 'fr', 'de'];

function translatedNote(text, lang) {
  return notes.get(text)?.[noteLanguages.indexOf(lang)] ?? text;
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content != null) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function renderResult({command, match}, lang, copy) {
  const item = document.createElement('li');
  const title = element('div', null, 'command-title');
  title.append(element('code', command.syntax), element('span', copy[command.status], 'command-badge'));
  if (match === 'similar') title.append(element('span', copy.similar, 'command-context'));
  title.append(element('span', copy[command.category], 'command-context'));
  item.append(title);
  const description = (lang === 'zh' ? command.zh : translatedNote(command.en, lang)) ?? command.warning;
  if (description) item.append(element('p', description));
  if (command.packages?.length) item.append(element('p', command.packages.join(', '), 'command-context'));
  const parameters = command.parameters;
  if (!parameters?.length) {
    item.append(element('p', parameters ? copy.noParameters : copy.unknownParameters, 'command-context'));
  } else {
    const details = document.createElement('details');
    details.open = match === 'exact';
    details.append(element('summary', copy.description + ' (' + parameters.length + ')'));
    const list = document.createElement('dl');
    for (const parameter of parameters) {
      const term = document.createElement('dt');
      term.append(element('code', parameter.syntax));
      const note = lang === 'zh' ? parameter.zh : translatedNote(parameter.en, lang);
      const detail = element('dd', copy[parameter.status] + (note ? ' · ' + note : ''));
      list.append(term, detail);
    }
    details.append(list);
    item.append(details);
  }
  return item;
}

for (const widget of document.querySelectorAll('[data-command-search]')) {
  const input = widget.querySelector('input');
  const list = widget.querySelector('ul');
  const live = widget.querySelector('[role=status]');
  const filter = widget.querySelector('select');
  const full = widget.dataset.commandSearch === 'full';
  let language;

  function update() {
    const requested = widget.closest('[lang]')?.lang.split('-')[0];
    const lang = Object.hasOwn(strings, requested) ? requested : 'en';
    const copy = strings[lang];
    if (filter && lang !== language) {
      const selected = filter.value;
      filter.replaceChildren(...['', 'editable', 'render', 'source', 'insertion'].map(status => {
        const option = element('option', copy[status || 'all']);
        option.value = status;
        return option;
      }));
      filter.value = selected;
      filter.setAttribute('aria-label', copy.status);
    }
    language = lang;
    const scope = filter?.value ? supportedCommands.filter(item => item.status === filter.value) : supportedCommands;
    const results = !full && !input.value.trim() ? [] : searchSupportedCommands(input.value, scope);
    const visible = full ? results : results.slice(0, 6);
    list.replaceChildren(...visible.map(result => renderResult(result, lang, copy)));
    live.textContent = !full && !input.value.trim() ? '' :
      results.length ? copy.count(visible.length, results.length) : copy.empty;
  }

  input.addEventListener('input', update);
  filter?.addEventListener('change', update);
  const observer = new MutationObserver(update);
  for (const owner of new Set([document.documentElement, widget.closest('[lang]')])) {
    if (owner) observer.observe(owner, {attributes: true, attributeFilter: ['lang']});
  }
  update();
}
