import {searchSupportedCommands, supportedCommands} from '/latex/supported-commands.mjs';

const strings = {
  zh: {
    module: '模块字段',
    packageIndex: '宏包索引',
    sensitive: '受宏包影响的命令 · 可能需要源码编辑',
    fields: '参数字段',
    partial: '宏包 · 未完整支持',
    description: '参数', noParameters: '无参数', unknownParameters: '参数支持尚未逐项核对',
    empty: '未找到相关命令。试试命令名或环境名。',
    similar: '相关项', editable: '可交互编辑', render: '仅渲染', source: '源码中编辑',
    insertion: '可插入，支持待核对', all: '所有状态', status: '支持状态',
    figures: '图片', tables: '表格', document: '文档', lists: '列表', text: '文本',
    references: '引用和文件', math: '数学',
    count: (shown, total) => '显示 ' + shown + ' / ' + total + ' 项',
  },
  en: {
    module: 'Module fields',
    packageIndex: 'Package index',
    sensitive: 'Package-sensitive names · may require Source',
    fields: 'Argument fields',
    partial: 'Package · incomplete',
    description: 'Parameters', noParameters: 'No parameters', unknownParameters: 'Parameter support has not been verified',
    empty: 'No related commands found. Try a command or environment name.',
    similar: 'Related', editable: 'Visually editable', render: 'Render only', source: 'Edit in Source',
    insertion: 'Insertable · support unverified', all: 'All statuses', status: 'Support status',
    figures: 'Figures', tables: 'Tables', document: 'Document', lists: 'Lists', text: 'Text',
    references: 'References and files', math: 'Math',
    count: (shown, total) => shown + ' of ' + total + ' entries shown',
  },
  ja: {
    module: 'モジュール項目',
    packageIndex: 'パッケージ一覧',
    sensitive: 'パッケージに依存する名前・ソース編集が必要な場合があります',
    fields: '引数フィールド',
    partial: 'パッケージ・一部対応',
    description: '引数', noParameters: '引数なし', unknownParameters: '引数の対応状況は未確認',
    empty: '関連するコマンドが見つかりません。コマンド名または環境名を入力してください。',
    similar: '関連項目', editable: '視覚的に編集可能', render: '表示のみ', source: 'ソースで編集',
    insertion: '挿入可能・対応未確認', all: 'すべての状態', status: '対応状況',
    figures: '図', tables: '表', document: '文書', lists: 'リスト', text: 'テキスト',
    references: '参照とファイル', math: '数式',
    count: (shown, total) => total + ' 件中 ' + shown + ' 件を表示',
  },
  fr: {
    module: 'Champs du module',
    packageIndex: 'Liste des paquets',
    sensitive: 'Noms dépendant du paquet · édition en source parfois nécessaire',
    fields: 'Champs de paramètres',
    partial: 'Paquet · couverture partielle',
    description: 'Paramètres', noParameters: 'Aucun paramètre', unknownParameters: 'Prise en charge des paramètres non vérifiée',
    empty: 'Aucune commande associée. Essayez un nom de commande ou d’environnement.',
    similar: 'Associé', editable: 'Éditable visuellement', render: 'Rendu uniquement', source: 'Éditer dans la vue Source',
    insertion: 'Insertion possible · prise en charge non vérifiée', all: 'Tous les états', status: 'Prise en charge',
    figures: 'Figures', tables: 'Tableaux', document: 'Document', lists: 'Listes', text: 'Texte',
    references: 'Références et fichiers', math: 'Mathématiques',
    count: (shown, total) => shown + ' éléments sur ' + total,
  },
  de: {
    module: 'Modulfelder',
    packageIndex: 'Paketverzeichnis',
    sensitive: 'Paketabhängige Namen · ggf. Quelltextbearbeitung erforderlich',
    fields: 'Argumentfelder',
    partial: 'Paket · teilweise unterstützt',
    description: 'Parameter', noParameters: 'Keine Parameter', unknownParameters: 'Parameterunterstützung noch nicht geprüft',
    empty: 'Keine passenden Befehle gefunden. Suchen Sie nach einem Befehls- oder Umgebungsnamen.',
    similar: 'Ähnlich', editable: 'Visuell bearbeitbar', render: 'Nur Darstellung', source: 'Im Quelltext bearbeiten',
    insertion: 'Einfügbar · Unterstützung ungeprüft', all: 'Alle Status', status: 'Unterstützung',
    figures: 'Abbildungen', tables: 'Tabellen', document: 'Dokument', lists: 'Listen', text: 'Text',
    references: 'Verweise und Dateien', math: 'Mathematik',
    count: (shown, total) => shown + ' von ' + total + ' Einträgen',
  },
};

const supportCopy = {
  "zh": {
    "compile": "已通过外部编译验收",
    "unverified": "尚未验证",
    "defaultOptions": "默认选项",
    "profile": "Lineae 预览",
    "onlyEngine": "仅限此引擎",
    "testedEngine": "验收引擎",
    "tools": "外部工具",
    "evidence": "验收编号",
    "supplementUnavailable": "暂时无法读取 3a 验收目录。",
    "packageOptions": "每行是一组验收过的宏包选项。编译验收表示该组合已在指定引擎和外部工具下验证。",
    "bibliographyBody": "可编辑受支持的条目正文。浏览器不按最宽标签参数复现标签栏宽度。",
    "referenceScope": "保留作用域和正文。局部资源与书目生成依赖外部编译。",
    "amsrefsPreview": "预览正文中直接声明的条目。外部数据文件由 TeX 处理。",
    "acronymPreview": "静态预览取决于已加载的宏包及条目定义。",
    "glossaryPreview": "可预览已在正文声明的条目。页码和外部索引仍由编译生成。",
    "generatedGlossary": "仅识别受支持提供者的生成列表。最终术语表依赖编译和外部工具。",
    "generatedIndex": "保留索引条目和受支持的结构。最终排序、页码和索引由外部工具生成。",
    "citationPreview": "引用预览取决于宏包和已识别的样式。",
    "externalCitation": "保留引用语法。精确格式由宏包及外部编译决定。",
    "externalBibliography": "最终书目由所选宏包和外部后端生成。",
    "externalGlossary": "外部条目保持为源码引用，浏览器不会加载它们来生成列表。",
    "glossaryType": "浏览器支持 title。指定 type 的写法保留在源码中。",
    "driver": "驱动选项各自要求对应的编译引擎。",
    "raw-placeholder": "字面占位符保留在源码中。",
    "raw-version-sensitive": "依赖宏包版本，保留源码。",
    "raw-class-specific": "仅在匹配的文档类及依赖下适用。",
    "raw-document-custom": "文档或类自行定义的环境，原样保留。"
  },
  "en": {
    "compile": "External compilation verified",
    "unverified": "Unverified",
    "defaultOptions": "Default options",
    "profile": "Lineae preview",
    "onlyEngine": "Required engine",
    "testedEngine": "Tested engine",
    "tools": "External tools",
    "evidence": "Acceptance case",
    "supplementUnavailable": "The 3A acceptance catalogue could not be loaded.",
    "packageOptions": "Each row is a package configuration from the acceptance matrix. Compilation verification uses the listed engine and external tools.",
    "bibliographyBody": "Supported entry text is editable. The browser does not reproduce the label column width from the widest-label argument.",
    "referenceScope": "The scope and its body are preserved. Scoped resource resolution and bibliography generation require external compilation.",
    "amsrefsPreview": "Previews entries declared directly in the document. TeX handles external data files.",
    "acronymPreview": "Static preview depends on the loaded package and entry definitions.",
    "glossaryPreview": "Previews entries defined in the document. Compilation supplies page numbers and external indexing.",
    "generatedGlossary": "Recognition is limited to generated lists from supported providers. Final output requires TeX and external tools.",
    "generatedIndex": "Preserves entries and supported structures. External tools generate final ordering, page numbers and index output.",
    "citationPreview": "Citation preview depends on the package and recognised style.",
    "externalCitation": "Citation syntax is preserved. Exact formatting is handled by the package and external compilation.",
    "externalBibliography": "The selected package and external backend generate the final bibliography.",
    "externalGlossary": "External entries stay as source references. The browser does not load them to generate the list.",
    "glossaryType": "The browser supports title. An explicit type stays in Source.",
    "driver": "An explicit driver requires its matching compilation engine.",
    "raw-placeholder": "Literal placeholder retained in Source.",
    "raw-version-sensitive": "Package-version dependent. Preserved in Source.",
    "raw-class-specific": "Requires the matching document class and dependencies.",
    "raw-document-custom": "A document- or class-defined environment. Preserved in Source."
  },
  "ja": {
    "compile": "外部コンパイルを検証済み",
    "unverified": "未検証",
    "defaultOptions": "既定のオプション",
    "profile": "Lineae プレビュー",
    "onlyEngine": "必須エンジン",
    "testedEngine": "検証エンジン",
    "tools": "外部ツール",
    "evidence": "検証 ID",
    "supplementUnavailable": "3A の検証一覧を読み込めませんでした。",
    "packageOptions": "各行は検証マトリクスのパッケージ構成です。表示されたエンジンと外部ツールでコンパイルを検証しています。",
    "bibliographyBody": "対応する項目の本文は編集できます。ブラウザーは最大ラベル引数からラベル列の幅を再現しません。",
    "referenceScope": "スコープと本文を保持します。ローカルリソースの解決と参考文献の生成には外部コンパイルが必要です。",
    "amsrefsPreview": "文書内で直接定義された項目を表示します。外部データは TeX が処理します。",
    "acronymPreview": "静的プレビューは読み込まれたパッケージと項目の定義に依存します。",
    "glossaryPreview": "文書内の定義を表示します。ページ番号と外部索引はコンパイルで生成されます。",
    "generatedGlossary": "対応する提供元が生成した一覧のみを認識します。最終出力には TeX と外部ツールが必要です。",
    "generatedIndex": "項目と対応する構造を保持します。最終的な順序、ページ番号、索引は外部ツールが生成します。",
    "citationPreview": "引用のプレビューはパッケージと認識された書式に依存します。",
    "externalCitation": "引用構文を保持します。正確な書式はパッケージと外部コンパイルで確定します。",
    "externalBibliography": "最終的な参考文献は選択されたパッケージと外部バックエンドで生成します。",
    "externalGlossary": "外部項目はソース参照として保持されます。ブラウザーは一覧生成のために読み込みません。",
    "glossaryType": "ブラウザーでは title に対応します。type の指定はソースに保持されます。",
    "driver": "ドライバーの明示指定には対応するコンパイルエンジンが必要です。",
    "raw-placeholder": "リテラルのプレースホルダーをソースに保持します。",
    "raw-version-sensitive": "パッケージのバージョンに依存し、ソースに保持されます。",
    "raw-class-specific": "対応する文書クラスと依存関係が必要です。",
    "raw-document-custom": "文書またはクラス固有の環境で、ソースに保持されます。"
  },
  "fr": {
    "compile": "Compilation externe vérifiée",
    "unverified": "Non vérifié",
    "defaultOptions": "Options par défaut",
    "profile": "Aperçu Lineae",
    "onlyEngine": "Moteur requis",
    "testedEngine": "Moteur testé",
    "tools": "Outils externes",
    "evidence": "Cas de validation",
    "supplementUnavailable": "Impossible de charger le catalogue de validation 3A.",
    "packageOptions": "Chaque ligne provient de la matrice de validation. La vérification de compilation utilise le moteur et les outils indiqués.",
    "bibliographyBody": "Le texte des entrées compatibles est éditable. Le navigateur ne reproduit pas la largeur de la colonne des étiquettes.",
    "referenceScope": "La portée et son contenu sont préservés. La résolution locale des ressources et la bibliographie nécessitent une compilation externe.",
    "amsrefsPreview": "Aperçu des entrées déclarées dans le document. TeX traite les fichiers de données externes.",
    "acronymPreview": "L’aperçu statique dépend du paquet chargé et des définitions d’entrées.",
    "glossaryPreview": "Aperçu des entrées définies dans le document. La compilation fournit les numéros de page et l’indexation externe.",
    "generatedGlossary": "Seules les listes générées par les fournisseurs pris en charge sont reconnues. Le résultat final exige TeX et des outils externes.",
    "generatedIndex": "Les entrées et structures compatibles sont préservées. Des outils externes génèrent le tri, les numéros de page et l’index final.",
    "citationPreview": "L’aperçu dépend du paquet et du style reconnu.",
    "externalCitation": "La syntaxe de citation est préservée. Le paquet et la compilation externe déterminent la mise en forme exacte.",
    "externalBibliography": "Le paquet choisi et son moteur externe génèrent la bibliographie finale.",
    "externalGlossary": "Les entrées externes restent des références dans le code. Le navigateur ne les charge pas pour produire la liste.",
    "glossaryType": "Le navigateur prend en charge title. Un type explicite reste dans le code source.",
    "driver": "Un pilote explicite requiert le moteur de compilation correspondant.",
    "raw-placeholder": "Le paramètre fictif est conservé dans le code source.",
    "raw-version-sensitive": "Dépend de la version du paquet. Conservé dans le code source.",
    "raw-class-specific": "Requiert la classe de document et les dépendances correspondantes.",
    "raw-document-custom": "Environnement défini par le document ou la classe, conservé dans le code source."
  },
  "de": {
    "compile": "Externe Kompilierung geprüft",
    "unverified": "Ungeprüft",
    "defaultOptions": "Standardoptionen",
    "profile": "Lineae-Vorschau",
    "onlyEngine": "Erforderliche Engine",
    "testedEngine": "Geprüfte Engine",
    "tools": "Externe Werkzeuge",
    "evidence": "Prüffall",
    "supplementUnavailable": "Der 3A-Prüfkatalog konnte nicht geladen werden.",
    "packageOptions": "Jede Zeile ist eine Paketkonfiguration aus der Prüfmatrix. Die Kompilierung wurde mit der angegebenen Engine und externen Werkzeugen geprüft.",
    "bibliographyBody": "Der Text unterstützter Einträge ist bearbeitbar. Der Browser bildet die Spaltenbreite aus dem Argument für die breiteste Marke nicht nach.",
    "referenceScope": "Geltungsbereich und Inhalt bleiben erhalten. Lokale Ressourcenauflösung und Literaturlistenerstellung erfordern externe Kompilierung.",
    "amsrefsPreview": "Einträge direkt im Dokument werden dargestellt. TeX verarbeitet externe Datendateien.",
    "acronymPreview": "Die statische Vorschau hängt vom geladenen Paket und den Eintragsdefinitionen ab.",
    "glossaryPreview": "Im Dokument definierte Einträge werden dargestellt. Kompilierung erzeugt Seitenzahlen und externe Indexierung.",
    "generatedGlossary": "Nur erzeugte Listen unterstützter Anbieter werden erkannt. Die endgültige Ausgabe benötigt TeX und externe Werkzeuge.",
    "generatedIndex": "Einträge und unterstützte Strukturen bleiben erhalten. Externe Werkzeuge erzeugen Sortierung, Seitenzahlen und das endgültige Register.",
    "citationPreview": "Die Zitationsvorschau hängt vom Paket und vom erkannten Stil ab.",
    "externalCitation": "Die Zitationssyntax bleibt erhalten. Paket und externe Kompilierung bestimmen das genaue Format.",
    "externalBibliography": "Das gewählte Paket und das externe Backend erzeugen das endgültige Literaturverzeichnis.",
    "externalGlossary": "Externe Einträge bleiben Quelltextverweise. Der Browser lädt sie nicht zur Listenerstellung.",
    "glossaryType": "Der Browser unterstützt title. Ein ausdrücklich gesetztes type bleibt im Quelltext.",
    "driver": "Ein expliziter Treiber benötigt die passende Kompilierungs-Engine.",
    "raw-placeholder": "Der wörtliche Platzhalter bleibt im Quelltext.",
    "raw-version-sensitive": "Abhängig von der Paketversion. Bleibt im Quelltext.",
    "raw-class-specific": "Erfordert die passende Dokumentklasse und ihre Abhängigkeiten.",
    "raw-document-custom": "Eine vom Dokument oder der Klasse definierte Umgebung bleibt im Quelltext."
  }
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

const engineNames = {xelatex: 'XeLaTeX', lualatex: 'LuaLaTeX', pdflatex: 'pdfLaTeX'};

function supportMetadata(record, copy) {
  return [
    record.onlyEngine && copy.onlyEngine + ' · ' + engineNames[record.onlyEngine],
    record.profile && copy.profile + ' · ' + engineNames[record.profile],
    record.testedEngine && copy.testedEngine + ' · ' + engineNames[record.testedEngine],
    record.tools?.length && copy.tools + ' · ' + record.tools.join(', '),
    record.evidence?.length && copy.evidence + ' · ' + record.evidence.join(', '),
  ].filter(Boolean);
}

function renderResult({command, match}, lang, copy) {
  const item = document.createElement('li');
  const title = element('div', null, 'command-title');
  title.append(element('code', command.syntax), element('span', copy[command.status], 'command-badge'));
  if (match === 'similar') title.append(element('span', copy.similar, 'command-context'));
  title.append(element('span', copy[command.category], 'command-context'));
  item.append(title);
  const description = copy[command.noteKey]
    ?? (lang === 'zh' ? command.zh : translatedNote(command.en, lang)) ?? command.warning;
  if (description) item.append(element('p', description));
  if (command.packages?.length) item.append(element('p', command.packages.join(', '), 'command-context'));
  if (command.provider) item.append(element('p', command.provider, 'command-context'));
  const metadata = supportMetadata(command, copy);
  if (metadata.length) item.append(element('p', metadata.join(' / '), 'command-context'));
  if (command.sourceSensitive?.length) {
    const names = document.createElement('details');
    names.append(element('summary', copy.sensitive + ' (' + command.sourceSensitive.length + ')'));
    names.append(element('code', command.sourceSensitive.map(name => '\\' + name).join(' ')));
    item.append(names);
  }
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
      term.append(parameter.syntax
        ? element('code', parameter.syntax) : element('span', copy.defaultOptions));
      const note = copy[parameter.noteKey]
        ?? (lang === 'zh' ? parameter.zh : translatedNote(parameter.en, lang));
      const detail = element('dd', [copy[parameter.status], note, ...(parameter.packages ?? [])]
        .filter(Boolean).join(' · '));
      const metadata = supportMetadata(parameter, copy);
      if (metadata.length) detail.append(element('div', metadata.join(' / '), 'command-context'));
      list.append(term, detail);
    }
    details.append(list);
    item.append(details);
  }
  return item;
}

const supplement = fetch(new URL('commands-3a.json', import.meta.url))
  .then(response => {
    if (!response.ok) throw new Error('Catalogue request failed');
    return response.json();
  }).catch(() => null);

for (const widget of document.querySelectorAll('[data-command-search]')) {
  const input = widget.querySelector('input');
  const list = widget.querySelector('ul');
  const live = widget.querySelector('[role=status]');
  const filter = widget.querySelector('select');
  const full = widget.dataset.commandSearch === 'full';
  let language, catalogue = supportedCommands, supplementMissing = false;

  function update() {
    const requested = widget.closest('[lang]')?.lang.split('-')[0];
    const lang = Object.hasOwn(strings, requested) ? requested : 'en';
    const copy = {...strings[lang], ...supportCopy[lang]};
    if (filter && lang !== language) {
      const selected = filter.value;
      filter.replaceChildren(...['', 'packageIndex', 'module', 'fields', 'editable', 'render', 'source', 'compile', 'unverified', 'insertion'].map(status => {
        const option = element('option', copy[status || 'all']);
        option.value = status;
        return option;
      }));
      filter.value = selected;
      filter.setAttribute('aria-label', copy.status);
    }
    language = lang;
    const status = filter?.value;
    const scope = status ? catalogue.filter(item => item.status === status
      || (status === 'module' && item.provider?.startsWith('Modules › ') && item.status === 'editable')
      || (status === 'packageIndex' && item.syntax.startsWith('\\usepackage{'))
      || (['compile', 'unverified'].includes(status) && item.parameters?.some(param =>
        param.status === status || (status === 'compile' && param.testedEngine))))
      : catalogue;
    const results = !full && !input.value.trim() ? [] : searchSupportedCommands(input.value, scope);
    const visible = full ? results : results.slice(0, 6);
    list.replaceChildren(...visible.map(result => renderResult(result, lang, copy)));
    live.textContent = !full && !input.value.trim() ? '' :
      results.length ? copy.count(visible.length, results.length) : copy.empty;
    if (supplementMissing && (full || input.value.trim())) {
      live.textContent = [live.textContent, copy.supplementUnavailable].filter(Boolean).join(' ');
    }
  }

  input.addEventListener('input', update);
  filter?.addEventListener('change', update);
  const observer = new MutationObserver(update);
  for (const owner of new Set([document.documentElement, widget.closest('[lang]')])) {
    if (owner) observer.observe(owner, {attributes: true, attributeFilter: ['lang']});
  }
  update();
  supplement.then(entries => {
    if (!entries) supplementMissing = true;
    else catalogue = [
      ...supportedCommands.filter(item => item.status !== 'insertion'), ...entries,
      ...supportedCommands.filter(item => item.status === 'insertion'),
    ];
    update();
  });
}
