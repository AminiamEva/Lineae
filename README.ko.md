<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">LaTeX 문서를 화면에서 바로 편집하세요</h3>
<p align="center">오픈소스 WYSIWYG LaTeX 편집기</p>

<p align="center"><a href="https://lineae.aminiam.com/homepage/">공식 웹사이트</a> · <a href="https://lineae.aminiam.com/docs/">사용 설명서</a> · <a href="https://lineae.aminiam.com/">온라인 체험</a> · <a href="https://github.com/AminiamEva/Lineae/releases">다운로드</a> · <a href="https://github.com/AminiamEva/Lineae/issues">문제 신고</a></p>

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

LaTeX로 논문을 쓰다 보면 수식이나 그림의 배치를 확인하기 위해 수시로 컴파일하게 됩니다. Lineae는 조판된 문서를 워드 프로세서처럼 직접 편집할 수 있도록 만든 에디터입니다. 파일은 기존과 같은 `.tex` 형식을 사용합니다. 편집 화면을 TeX의 실제 출력 결과에 최대한 가깝게 만드는 것이 개발의 핵심 목표입니다.

## 주요 기능

### 문서 편집

본문, 제목, 목록, 표를 화면에서 바로 수정할 수 있습니다. 기본 서식, 키보드 단축키, 실행 취소 및 다시 실행을 지원하며 페이지 단위 보기와 연속 보기 중 선택할 수 있습니다.

<p align="center"><img src="docs/media/document-editing.webp" alt="문서 편집" width="100%"></p>

### 수식 편집

본문에 들어가는 수식과 별도로 배치되는 수식 모두 직접 편집할 수 있습니다. LaTeX 명령어를 입력하거나 키보드로 분수, 적분, 행렬 안에서 커서를 이동할 수 있습니다.

<p align="center"><img src="docs/media/math-editing.webp" alt="수식 편집" width="100%"></p>

### 네이티브 LaTeX와 소스 보존

네이티브 `.tex` 파일을 문서, 소스 및 분할 보기에서 편집합니다. 지원되는 시각적 편집은 국소적인 소스 패치로 변경하지 않은 텍스트, 주석, 공백 및 명령 표기를 보존합니다.

<p align="center"><img src="docs/media/source-switching.webp" alt="문서와 소스 코드" width="100%"></p>

### 실시간 편집과 TeX 조판

편집 내용을 즉시 조판에 반영하며 TeX 출력을 기준으로 사용합니다. 하이브리드 렌더링 구조는 조판 정보를 비동기적으로 가져옵니다.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="조판 정확도" width="100%"></p>

### TikZ와 회로도

TikZ 코드를 작성하며 그림을 미리 볼 수 있고, CircuiTikZ의 그래픽 편집기로 회로도를 그릴 수도 있습니다. 완성된 그림은 이미지 대신 LaTeX 코드로 삽입할 수 있어 나중에도 수정할 수 있습니다.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="회로 편집" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 소스 편집" width="100%"></p>

### 프로젝트 관리

여러 소스 파일과 관련 리소스를 관리할 수 있습니다. 지원하는 범위에서 그림, 레이블, 상호 참조를 삽입할 수 있으며 별도의 BibTeX/BibLaTeX 참고문헌 모듈도 제공합니다.

<p align="center"><img src="docs/media/project-editing.webp" alt="프로젝트 관리" width="100%"></p>

### 템플릿과 작업 공간

내장 라이브러리는 로컬 썸네일과 다국어 템플릿을 제공합니다. 데스크톱 시작 화면에서 새 문서, 최근 문서 및 기존 프로젝트를 열 수 있습니다.

## 관련 편집기 비교

[기능 비교표(영어)](README.md#comparison-with-related-editors)

## 시작하기

**웹 버전：** [lineae.aminiam.com](https://lineae.aminiam.com/)

**데스크톱 버전：** [GitHub Releases](https://github.com/AminiamEva/Lineae/releases)에서 Windows x64 및 macOS Apple Silicon 빌드를 내려받을 수 있습니다. 지원 기능과 설치 요건은 릴리스 노트를 참고하세요. 초기 패키지는 서명되지 않았거나 애드혹 서명만 적용되었을 수 있습니다. 웹과 데스크톱의 렌더링 및 컴파일 기능은 다를 수 있습니다.

[macOS 설치 가이드](docs/macos-distribution.md#install-and-verify-on-a-mac)

## 아키텍처

편집, 소스 동기화, 조판, 애플리케이션의 네 계층으로 구성됩니다. 구조화된 편집, LaTeX 파싱과 국소 패치, 비동기 조판을 분리하며 웹과 데스크톱에서 편집기를 공유합니다.

[엔진 선택](docs/dual-engine/ENGINE_RESOLUTION.md) · [정확도와 한계](docs/dual-engine/ACCURACY_MATRIX.md) · [문헌 API](docs/bib-engine/API.md)

## 개발 현황

현재 개발 과제는 무손실 왕복 편집, 비동기 조판 보정, TeX 엔진 및 패키지 호환성, 데스크톱 안정화, 실시간 공동 편집입니다.

[릴리스](https://github.com/AminiamEva/Lineae/releases)

## 로컬 빌드

Node.js, npm을 설치한 뒤 다음 명령을 실행하세요.

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run vendor:mathlive
npm run vendor:tikz
npm run build
npm start
```

서버를 실행한 뒤 [localhost:8000](http://localhost:8000)에 접속하세요.

데스크톱 앱을 빌드하려면 [빌드 가이드](docs/desktop-preview.md)를 참고하세요. 변경 사항을 제출할 때는 기존 테스트 및 CI 절차를 따라 주세요.

## 기여 방법

버그 제보, 최소 재현 예제, 문서 개선 및 PR을 환영합니다. 외부 기여자는 CLA에 동의해야 하며 계약 내용이 실질적으로 변경되면 다시 동의해야 합니다. 자세한 절차는 아래 기여 가이드를 참고해 주세요.

[기여 가이드](CONTRIBUTING.md) · [기여자 라이선스 계약](CLA.md) · [중국어 정본](CLA.zh-CN.md)

## 라이선스

별도 명시가 없는 한 [AGPL-3.0-only](LICENSE)로 배포됩니다. 타사 구성 요소는 각자의 라이선스를 따릅니다. [타사 고지](THIRD_PARTY_NOTICES.md)를 참조하세요.

## 기여자

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="기여자"></a>

