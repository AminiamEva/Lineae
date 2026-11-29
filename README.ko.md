<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">자연스럽게 쓰고, 아름답게 조판하세요.</h3>
<p align="center">오픈 소스 WYSIWYG LaTeX 편집기.</p>

<p align="center"><a href="https://lineae.aminiam.com/">온라인 체험</a> · <a href="https://github.com/AminiamEva/Lineae/releases">다운로드</a> · <a href="https://github.com/AminiamEva/Lineae/issues">문제 신고</a></p>

<p align="center">
  <a href="https://github.com/AminiamEva/Lineae/actions/workflows/pages.yml"><img alt="Build" src="https://img.shields.io/github/actions/workflow/status/AminiamEva/Lineae/pages.yml?branch=main&style=flat-square&label=build"></a>
  <a href="https://github.com/AminiamEva/Lineae/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/AminiamEva/Lineae?style=flat-square"></a>
  <a href="https://github.com/AminiamEva/Lineae/forks"><img alt="Forks" src="https://img.shields.io/github/forks/AminiamEva/Lineae?style=flat-square"></a>
  <a href="https://github.com/AminiamEva/Lineae/issues"><img alt="Issues" src="https://img.shields.io/github/issues/AminiamEva/Lineae?style=flat-square"></a>
  <a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img alt="Contributors" src="https://img.shields.io/github/contributors/AminiamEva/Lineae?style=flat-square"></a>
  <a href="https://github.com/AminiamEva/Lineae/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/AminiamEva/Lineae?style=flat-square"></a>
  <a href="LICENSE"><img alt="Licence: AGPL-3.0-only" src="https://img.shields.io/badge/licence-AGPL--3.0--only-blue?style=flat-square"></a>
</p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (BR)</a> · <a href="README.ru.md">Русский</a></p>

<p align="center"><img src="docs/media/overview.png" alt="Lineae 수학 문서 편집 화면" width="100%"></p>

## Lineae 소개

Lineae는 학술 및 기술 문서 작성을 위한 시각적 LaTeX 편집기입니다. 일반 .tex 파일을 중심으로 워드 프로세서의 편집 경험을 수학 문서에 제공합니다. 편집 화면에 TeX 조판을 반영하여 컴파일 결과와 일치시키는 것이 목표입니다. 현재 개발 중이며 완전한 일치는 아직 보장되지 않습니다.

## 기능

### 페이지에서 직접 작성

문단, 제목, 목록, 표를 직접 편집하고 서식 도구, 단축키, 실행 취소와 다시 실행을 사용합니다. 페이지 보기와 연속 보기를 지원합니다.

<p align="center"><img src="docs/media/document-editing.webp" alt="페이지에서 직접 작성" width="100%"></p>

### 문서 안에서 수식 편집

인라인 수식과 독립 수식을 직접 편집합니다. LaTeX 명령을 입력하고 분수, 적분, 행렬 등의 구조를 키보드로 탐색합니다.

<p align="center"><img src="docs/media/math-editing.webp" alt="문서 안에서 수식 편집" width="100%"></p>

### 시각적 편집과 네이티브 LaTeX

문서, 소스, 분할 보기 사이를 전환합니다. 일반 .tex 파일을 열어 지원되는 구조를 시각적으로 편집하고 언제든 소스로 돌아갑니다. 지원하지 않는 구조는 가능한 한 소스로 유지합니다.

<p align="center"><img src="docs/media/source-switching.webp" alt="시각적 편집과 네이티브 LaTeX" width="100%"></p>

### 충실한 조판을 향해

TeX 컴파일 결과를 기준으로 글꼴, 간격, 수식 배치, 줄바꿈, 페이지 치수를 재현하고자 합니다. 반응성 높은 편집과 TeX 기반 레이아웃 정보를 결합하도록 렌더링 구조를 발전시키고 있습니다.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="충실한 조판을 향해" width="100%"></p>

### LaTeX로 그림 그리기

소스 편집기와 렌더링 미리보기로 TikZ 그림을 만들거나 시각적 CircuiTikZ 디자이너로 회로를 그립니다. 결과를 비트맵 대신 LaTeX로 삽입할 수 있습니다.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="회로 편집" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 소스 편집" width="100%"></p>

### LaTeX 프로젝트 관리

문서와 리소스를 정리하고 여러 소스 파일을 편집하며 지원 범위 내에서 그림, 레이블, 참조를 삽입합니다. 독립형 BibTeX/BibLaTeX 모듈도 포함됩니다.

<p align="center"><img src="docs/media/project-editing.webp" alt="LaTeX 프로젝트 관리" width="100%"></p>

## 시작하기

**웹.** [lineae.aminiam.com](https://lineae.aminiam.com/)

**데스크톱.** [GitHub Releases](https://github.com/AminiamEva/Lineae/releases)에서 Windows x64 및 macOS Apple Silicon 빌드를 내려받을 수 있습니다. 지원 기능과 설치 요건은 릴리스 노트를 참고하세요. 초기 패키지는 서명되지 않았거나 애드혹 서명만 적용되었을 수 있습니다. 웹과 데스크톱의 렌더링 및 컴파일 기능은 다를 수 있습니다.

[macOS 설치 가이드](docs/macos-distribution.md#install-and-verify-on-a-mac)

## 아키텍처

구조화 편집에는 ProseMirror, 수식 입력에는 MathLive를 사용합니다. 소스를 인식하는 LaTeX 계층이 편집 모델과 네이티브 파일을 연결합니다. 반응성 높은 편집 화면과 TeX 엔진의 레이아웃 정보를 결합하고 최종 조판은 TeX를 기준으로 삼도록 설계되었습니다.

[편집기 아키텍처](docs/EDITOR_ARCHITECTURE.md) · [엔진 선택](docs/dual-engine/ENGINE_RESOLUTION.md) · [정확도와 한계](docs/dual-engine/ACCURACY_MATRIX.md) · [문헌 API](docs/bib-engine/API.md)

## 개발 현황

Lineae는 초기 개발 단계입니다. 가져오기와 시각적 편집의 지원 범위는 확대되고 있으며 복잡한 패키지나 사용자 정의 매크로는 소스 편집이 필요할 수 있습니다. 편집 후 소스 표현이 달라질 수 있습니다. 정확한 레이아웃 일치와 일반적인 무손실 왕복 변환은 개발 목표입니다. 렌더링 충실도, 편집 안정성, 소스 보존을 우선합니다.

[구현 로드맵](docs/IMPLEMENTATION_ROADMAP.md) · [릴리스](https://github.com/AminiamEva/Lineae/releases)

## 소스에서 빌드

웹 앱에는 Node.js, npm, Python 3이 필요합니다.

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

MathLive 리소스를 준비합니다.

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

TikZ 런타임을 준비합니다.

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

열기: [localhost:8000](http://localhost:8000)

[데스크톱 빌드 가이드](docs/desktop-preview.md). 기여 시 기존 테스트 및 CI 절차를 따라 주세요.

## 기여하기

버그 신고, 재현 가능한 LaTeX 예제, 문서와 코드 개선을 환영합니다. 외부 기여에는 CLA가 적용되며 중대한 개정 시 다시 명시적으로 동의해야 합니다.

[기여 가이드](CONTRIBUTING.md) · [기여자 라이선스 계약](CLA.md) · [중국어 정본](CLA.zh-CN.md)

## 라이선스

별도 명시가 없는 한 [AGPL-3.0-only](LICENSE)로 배포됩니다. 타사 구성 요소에는 각자의 라이선스가 적용됩니다. CircuiTikZ 편집기는 [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer)를 기반으로 하며 브라우저의 TikZ 미리보기에는 [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm)을 사용합니다.

## 기여자

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="기여자"></a>

Made with [contrib.rocks](https://contrib.rocks).
