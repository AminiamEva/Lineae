<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="apps/web/assets/brand/lineae-new-dark.png"><img src="apps/web/assets/brand/lineae-new-light.png" alt="Lineæ" width="207" height="96"></picture></p>

<h3 align="center">LaTeX 문서를 화면에서 바로 편집하세요</h3>
<p align="center">오픈소스 WYSIWYG LaTeX 편집기</p>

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

LaTeX로 논문을 쓰다 보면 수식이나 그림의 배치를 확인하기 위해 수시로 컴파일하게 됩니다. Lineae는 조판된 문서를 워드 프로세서처럼 직접 편집할 수 있도록 만든 에디터입니다. 파일은 기존과 같은 `.tex` 형식을 사용합니다. 편집 화면을 TeX의 실제 출력 결과에 최대한 가깝게 만드는 것이 개발의 핵심 목표입니다.

## 주요 기능

### 문서 편집

본문, 제목, 목록, 표를 화면에서 바로 수정할 수 있습니다. 기본 서식, 키보드 단축키, 실행 취소 및 다시 실행을 지원하며 페이지 단위 보기와 연속 보기 중 선택할 수 있습니다.

<p align="center"><img src="docs/media/document-editing.webp" alt="문서 편집" width="100%"></p>

### 수식 편집

본문에 들어가는 수식과 별도로 배치되는 수식 모두 직접 편집할 수 있습니다. LaTeX 명령어를 입력하거나 키보드로 분수, 적분, 행렬 안에서 커서를 이동할 수 있습니다.

<p align="center"><img src="docs/media/math-editing.webp" alt="수식 편집" width="100%"></p>

### 문서와 소스 코드

문서 보기, 소스 보기, 분할 보기를 제공합니다. 기존 `.tex` 파일을 열어 지원되는 부분을 화면에서 편집할 수 있습니다. 아직 지원하지 않는 구문은 가능한 한 원본 코드로 남겨 직접 수정할 수 있도록 합니다.

<p align="center"><img src="docs/media/source-switching.webp" alt="문서와 소스 코드" width="100%"></p>

### 조판 정확도

글꼴, 간격, 수식 배치, 줄바꿈, 페이지 나눔은 실제 TeX 컴파일 결과를 기준으로 합니다. 편집 속도를 유지하면서 결과물에 가까운 화면을 표시할 수 있도록 렌더링 구조를 개선하고 있습니다.

<p align="center"><img src="docs/media/typesetting-fidelity.webp" alt="조판 정확도" width="100%"></p>

### TikZ와 회로도

TikZ 코드를 작성하며 그림을 미리 볼 수 있고, CircuiTikZ의 그래픽 편집기로 회로도를 그릴 수도 있습니다. 완성된 그림은 이미지 대신 LaTeX 코드로 삽입할 수 있어 나중에도 수정할 수 있습니다.

<p align="center"><img src="docs/media/circuit-editing.webp" alt="회로 편집" width="100%"></p>

<p align="center"><img src="docs/media/tikz-editing.webp" alt="TikZ 소스 편집" width="100%"></p>

### 프로젝트 관리

여러 소스 파일과 관련 리소스를 관리할 수 있습니다. 지원하는 범위에서 그림, 레이블, 상호 참조를 삽입할 수 있으며 별도의 BibTeX/BibLaTeX 참고문헌 모듈도 제공합니다.

<p align="center"><img src="docs/media/project-editing.webp" alt="프로젝트 관리" width="100%"></p>

## 시작하기

**웹 버전：** [lineae.aminiam.com](https://lineae.aminiam.com/)

**데스크톱 버전：** [GitHub Releases](https://github.com/AminiamEva/Lineae/releases)에서 Windows x64 및 macOS Apple Silicon 빌드를 내려받을 수 있습니다. 지원 기능과 설치 요건은 릴리스 노트를 참고하세요. 초기 패키지는 서명되지 않았거나 애드혹 서명만 적용되었을 수 있습니다. 웹과 데스크톱의 렌더링 및 컴파일 기능은 다를 수 있습니다.

[macOS 설치 가이드](docs/macos-distribution.md#install-and-verify-on-a-mac)

## 아키텍처

문서 편집에는 ProseMirror, 수식 입력에는 MathLive를 사용합니다. LaTeX 파싱 및 직렬화 모듈은 편집기의 문서 모델과 .tex 파일을 연결합니다. 렌더링은 TeX 엔진의 조판 정보를 활용하면서 편집 중 응답 속도를 유지할 수 있도록 설계하고 있습니다.

[편집기 아키텍처](docs/EDITOR_ARCHITECTURE.md) · [엔진 선택](docs/dual-engine/ENGINE_RESOLUTION.md) · [정확도와 한계](docs/dual-engine/ACCURACY_MATRIX.md) · [문헌 API](docs/bib-engine/API.md)

## 개발 현황

아직 초기 개발 단계입니다. 복잡한 패키지나 사용자 정의 매크로는 소스 코드를 직접 수정해야 할 수 있으며, 화면에서 편집한 내용이 기존 코드와 다른 형태로 저장될 수도 있습니다. 현재는 조판 정확도, 편집 안정성, 원본 코드 보존을 중점적으로 개선하고 있습니다. 모든 문서를 손실 없이 불러오고 편집하고 저장할 수 있는 단계는 아닙니다.

[구현 로드맵](docs/IMPLEMENTATION_ROADMAP.md) · [릴리스](https://github.com/AminiamEva/Lineae/releases)

## 로컬 빌드

Node.js, npm, Python 3을 설치한 뒤 다음 명령을 실행하세요.

```sh
git clone https://github.com/AminiamEva/Lineae.git
cd Lineae
npm ci
npm run build
```

MathLive 리소스를 설치합니다.

```sh
archive="$(npm pack mathlive@0.108.0 --silent)"
mkdir -p apps/web/vendor/mathlive
tar -xzf "$archive" -C apps/web/vendor/mathlive --strip-components=1 package/mathlive.min.js package/fonts
rm "$archive"
```

TikZ 실행에 필요한 파일을 설치합니다.

```sh
npm run vendor:tikz
```

```sh
python3 -m http.server 8000 --directory apps/web
```

서버를 실행한 뒤 [localhost:8000](http://localhost:8000)에 접속하세요.

데스크톱 앱을 빌드하려면 [빌드 가이드](docs/desktop-preview.md)를 참고하세요. 변경 사항을 제출할 때는 기존 테스트 및 CI 절차를 따라 주세요.

## 기여 방법

버그 제보, 최소 재현 예제, 문서 개선 및 PR을 환영합니다. 외부 기여자는 CLA에 동의해야 하며 계약 내용이 실질적으로 변경되면 다시 동의해야 합니다. 자세한 절차는 아래 기여 가이드를 참고해 주세요.

[기여 가이드](CONTRIBUTING.md) · [기여자 라이선스 계약](CLA.md) · [중국어 정본](CLA.zh-CN.md)

## 라이선스

별도 명시가 없는 한 [AGPL-3.0-only](LICENSE)로 배포됩니다. 타사 구성 요소에는 각자의 라이선스가 적용됩니다. CircuiTikZ 편집기는 [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer)를 기반으로 하며 브라우저의 TikZ 미리보기에는 [mp-tikz-wasm](https://github.com/jmckalex/mp-tikz-wasm)을 사용합니다.

## 기여자

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="기여자"></a>

기여자 목록은 [contrib.rocks](https://contrib.rocks)에서 생성했습니다.
