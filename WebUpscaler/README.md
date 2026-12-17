# WonLab WebUpscaler — Release 1

외부 서버 업로드 없이 **100% 브라우저 로컬(WebGPU / WebGL2 / WebCodecs / ONNX Runtime Web)**에서 동작하는 AI 동영상 & 이미지 업스케일러 **초경량 배포 패키지(~1.2 MB)**입니다.

---

## 패키지 구성 (`release1/`)

```text
release1/
├── index.html          # 웹앱 진입점 (상대 경로 `./assets/...` + HashRouter)
├── assets/             # 앱 JS 번들 (~1.14 MB) 및 CSS (~38 KB)
├── serve.mjs           # Node.js 내장 모듈 로컬 서버 (`npm start`, 별도 npm install 불필요)
├── serve.py            # Python 3 표준 라이브러리 로컬 서버 (`python serve.py`)
├── package.json        # `npm start` 실행용 설정
├── start-npm.bat       # Windows 더블클릭 실행 (Node.js / npm)
├── start-python.bat    # Windows 더블클릭 실행 (Python)
└── README.md           # 실행 및 배포 안내 문서
```

* 전체 용량 약 **1.2 MB** (최대 단일 파일 ~1.14 MB)로 **GitHub 웹 업로드(25 MB 제한)** 및 **GitHub Pages / Cloudflare Pages / Vercel / Netlify** 어디에나 바로 올릴 수 있습니다.
* AI 실행용 ONNX Runtime WASM 엔진은 공식 **jsDelivr CDN**에서 자동 로드되며 브라우저에 캐시됩니다.

---

## 실행 및 배포 방법

### 왜 `index.html`을 직접 더블클릭해서는 실행되지 않나요?

로컬 탐색기에서 `index.html`을 직접 열면 주소가 `file://...`로 열리는데, **브라우저의 기본 보안 정책** 때문에 아래 기능들이 차단됩니다 (앱 오류가 아닌 모든 최신 웹 브라우저의 공통 규격입니다):

1. **ES Module 로딩 차단 (CORS):** 최신 자바스크립트 모듈(`<script type="module">`)은 `file://` 경로에서 브라우저가 보안을 위해 로드를 차단합니다.
2. **핵심 API의 보안 컨텍스트(Secure Context) 필수:** **WebGPU**, **OPFS(임시 파일 저장소)**, **Cache API(AI 모델 로컬 캐시)**, **Screen Wake Lock(절전 방지)** 기능은 **`https://` 또는 `http://localhost`** 환경에서만 활성화됩니다.

> **웹 서버(GitHub Pages 포함)에 올리면 문제없이 바로 동작합니다!**  
> 이 앱은 별도의 백엔드/GPU 서버가 필요 없는 **100% 순수 정적 웹앱**입니다. **`index.html`과 `assets/` 폴더**만 일반 웹 서버(Nginx, Apache, IIS)나 정적 호스팅(**GitHub Pages**, Cloudflare Pages, Vercel, Netlify, S3 + CloudFront 등)에 **`https://` 주소로 그대로 올리면** 바로 정상 동작합니다.  
> 상대 경로(`base: './'`)와 해시 라우팅(`HashRouter`, `/#/process` 등)이 적용되어 있어 GitHub Pages 하위 경로(`https://아이디.github.io/저장소명/`)에서도 새로고침 404 없이 완벽하게 동작합니다.

따라서 **내 PC(로컬)에서 테스트하거나 개인용으로 실행할 때**만 아래 **npm** 또는 **Python** 로컬 서버를 띄워 `http://localhost`로 접속해 주시면 됩니다.

---

### 방법 1. npm / Node.js로 실행 (추천 · `npm install` 불필요)

Node.js (v18 이상 권장)가 설치되어 있으면 `release1` 폴더에서 바로 실행할 수 있습니다.

```bash
cd release1
npm start
```

* 기본 접속 주소: **http://localhost:4173/**
* 포트를 바꾸고 싶을 때: `node serve.mjs 8080`
* Windows에서는 **`start-npm.bat`** 파일을 더블클릭하면 서버 실행과 함께 브라우저가 자동으로 열립니다.

*(참고: 전체 개발 소스 폴더에서 실행할 경우 `npm install` → `npm run build` → `npm run preview` 또는 `npm run dev`를 사용합니다.)*

---

### 방법 2. Python으로 실행 (Python 3 표준 라이브러리만 사용)

#### ① 전용 스크립트 실행

```bash
cd release1
python serve.py
```

* 기본 접속 주소: **http://localhost:8000/**
* 포트를 바꾸고 싶을 때: `python serve.py 8080`
* Windows에서는 **`start-python.bat`** 파일을 더블클릭하면 서버 실행과 함께 브라우저가 자동으로 열립니다.

#### ② Python 기본 `http.server` 명령으로 실행

```bash
cd release1
python -m http.server 8000
```

* 접속 주소: **http://localhost:8000/**
* `HashRouter` + CDN WASM 구조이므로 기본 `python -m http.server`에서도 새로고침 404 없이 정상 동작합니다.

---

## 주요 기능

* **동영상 업스케일러 (`/#/` → `/#/process`)**
  * 지원 포맷: `MP4`, `MOV`, `WebM`, `MKV` (최대 2GB / 1시간) → **H.264 MP4** 출력 (원본 오디오 패스스루 유지)
  * 배율: `2×`, `4×`, `1080p` (브라우저 H.264 해상도 한계 초과 시 `4×` 자동 제한)
  * 모델 4종:
    * `Light` / `Soft`: AMD FSR 1.0 (EASU + Scale-Aware Luminance RCAS) GPU 셰이더 + `Detail (0~100%)`
    * `Ultra`: **Real-ESRGAN General v3** AI 신경망 (WebGPU) + `Denoise (0/30/50/75/100%)`
    * `Anime`: **Real-ESRGAN AnimeVideo v3** AI 신경망 (WebGPU)
  * 프레임 썸네일 스크러버, 변환 전/중 실시간 Before/After 분할 비교(최대 400% 확대·미니맵), 완료 후 동기화 비교 플레이어
  * **Screen Wake Lock API** (변환 중 절전 방지), 탭 이탈/닫기 방지 경고, 탭 제목 실시간 진행률 표시
* **이미지 업스케일러 (`/#/image-upscaler` → `/#/process-image`)**
  * 지원 포맷: `JPG`, `PNG`, `WebP` (최대 30MB · 드래그&드롭 및 `Ctrl+V` 클립보드 붙여넣기 지원)
  * 배율: `2×`, `4×` / 모델: `Fast`, `Sharp`, `Pixel Art`, `Best` (Real-ESRGAN AI)
  * 저장 형식: `JPG (92%)`, `PNG (무손실)`, `WebP (92% · 투명 유지)` (sRGB 저장 · EXIF 자동 제거)
* **언어 & AI 모델 캐시 관리**
  * 우측 상단 **`EN | 한글`** 토글 (기본값: 영어)
  * AI 모델(`Ultra`/`Anime`/`Best`, 약 2.5~4.9 MB)은 최초 1회 다운로드 후 브라우저 **Cache API**에 로컬 저장되며, **`/#/about` (How it works)** 화면에서 캐시 용량 확인 및 개별/전체 삭제 가능

---

## 권장 환경

* **브라우저:** 데스크톱 **Google Chrome** 또는 **Microsoft Edge** 최신 버전 (WebGPU + WebCodecs H.264 하드웨어 가속 지원)
* **네트워크:** `Light`/`Soft`/`Fast`/`Sharp`/`Pixel Art`는 완전 오프라인 동작하며, AI 신경망 모델(`Ultra`/`Anime`/`Best`)은 최초 1회 ONNX 런타임(jsDelivr CDN) 및 모델 다운로드 시 인터넷 연결이 필요합니다 (이후 브라우저 캐시 활용).
