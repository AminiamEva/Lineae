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

Lineae는 학술 논문과 기술 문서를 위한 시각적 LaTeX 편집기입니다. 익숙한 워드 프로세서 방식으로 수식이 포함된 문서를 편집하고 일반 `.tex` 파일을 그대로 읽고 저장할 수 있습니다.

TeX 조판을 편집 화면에 통합하여 페이지에서 직접 편집하고 LaTeX 소스를 다루면서 즉각적인 조판 결과를 확인할 수 있습니다.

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

[지원하는 LaTeX 명령(영어)](docs/supported-commands.md)

## 관련 편집기 비교

| 기능 | Lineæ | Overleaf | TeXmacs | LyX | Texpile |
| --- | --- | --- | --- | --- | --- |
| 네이티브 `.tex` 지원 | ✅ | ✅ | ❌ 가져오기/내보내기만 지원 | ❌ 가져오기/내보내기만 지원 | ✅ |
| 실시간 조판 피드백 | ✅ | 🟡 자동 재컴파일, 입력마다 조판하지는 않음 | ✅ 자체 엔진의 실시간 조판(LaTeX 출력 아님) | 🟡 WYSIWYM, 일부 요소 즉시 미리보기 | ✅ |
| 조판 페이지에서 직접 편집 | ✅ | ❌ | ✅ | ❌ | ❌ |
| 시각적 콘텐츠 편집 | ✅ | 🟡 별도의 시각적 편집기 | ✅ | ✅ | 🟡 본문 편집, 수식 등은 전용 편집기 사용 |
| LaTeX 초보자의 사용 편의성 | ✅ | 🟡 기본 편집은 쉽지만 고급 기능에는 LaTeX 지식 필요 | ✅ | 🟡 인터페이스에 익숙해져야 함 | ✅ |
| 다중 TeX 엔진 지원 | 🟡 XeLaTeX 및 LuaLaTeX 대부분 지원, pdfLaTeX 개발 중 | ✅ | ❌ 독립 조판 엔진 | ✅ | ✅ 실시간 미리보기는 LuaLaTeX만 지원 |
| LaTeX 패키지 지원 | 🟡 패키지 컴파일 지원, 시각적 편집 범위 제한 | ✅ | ❌ 독립 문서 모델 및 조판 엔진 | 🟡 패키지 지원, 네이티브 시각적 편집 범위 제한 | 🟡 패키지 컴파일 지원, 시각적 편집 범위 제한 |
| 프로젝트 성숙도 | 🟡 초기 단계, 활발히 개발 중 | ✅ 널리 쓰이는 성숙한 온라인 LaTeX 편집기 | ✅ | ✅ | 🟡 |
| 웹 버전 | ✅ | ✅ | ❌ | ❌ | 🟡 공동 편집 세션에서 브라우저 편집 지원 |
| 실시간 공동 편집 | ▶️ 계획 중 | ✅ | 🟡 실험적 지원 | ❌ | ✅ |
| 로컬 오프라인 사용 | ✅ | 🟡 자체 호스팅 필요 | ✅ | ✅ | ✅ |

✅ 지원/성숙 · 🟡 부분 지원, 제한 또는 개발 중 · ❌ 미지원 · ▶️ 계획 중

## 시작하기

**웹 버전：** [lineae.aminiam.com](https://lineae.aminiam.com/)

**데스크톱:** [GitHub Releases](https://github.com/AminiamEva/Lineae/releases)에서 Windows x64 또는 macOS Apple Silicon 버전을 다운로드하세요. [macOS 설치 안내](docs/macos-distribution.md#install-and-verify-on-a-mac)를 참고하세요.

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

별도 명시가 없는 한 [AGPL-3.0-only](LICENSE)로 배포됩니다. 타사 구성 요소는 각자의 라이선스를 따릅니다. [타사 고지](apps/web/assets/notices/)와 [라이선스 전문](apps/web/assets/licenses/)를 참조하세요.

## 기여자

<a href="https://github.com/AminiamEva/Lineae/graphs/contributors"><img src="https://contrib.rocks/image?repo=AminiamEva/lineae" alt="기여자"></a>

