# FRAME / 필름 랩 (ver2)

브라우저 안에서만 동작하는 로컬 WebGL 이미지·영상 필름 색보정 웹앱입니다. 이미지와 영상에 공개 분광 모델 기반 3D LUT 및 세부 현상 보정을 적용하고, 참조 이미지 색감에 맞춘 뒤, 원본 해상도 PNG · MP4/WebM 영상 · `.cube` 3D LUT로 저장할 수 있습니다.

---

## 1. 실행 방법

1. 이 `ver2` 폴더 전체를 그대로 유지한 상태에서 최신 **Chrome** 또는 **Edge**로 `index.html`을 엽니다.
2. 별도 설치·서버·외부 프로그램 없이 브라우저 내부에서만 100% 실행됩니다.
3. 선택한 이미지·영상·참조 파일은 외부 서버로 전송되지 않으며 기기 안에서만 처리됩니다.
4. WebGL 2(또는 WebGL 1 부동소수/하프플롯 텍스처) 및 WebCodecs(고속 영상 변환)를 지원하는 최신 브라우저를 권장합니다.

> 브라우저 자동 점검을 실행하려면 같은 폴더의 `qa.html`을 열면 됩니다.

---

## 2. 폴더 구성

| 경로 | 설명 |
|---|---|
| `index.html` | 메인 실행 파일 (UI·모달·레이아웃·스타일) |
| `app.js` | WebGL 2/1 렌더링, 뷰어 제어, 참조 매칭, 고속 비재생 영상 변환 및 입출력 로직 |
| `color.js` | sRGB·카메라 Log 디코딩, 색온도·톤·채도 보정, OKLab 변환, 사면체 3D LUT 보간, `.cube` 파싱/생성 엔진 |
| `muxer.js` | 외부 라이브러리 없는 순수 JS Fast-Start MP4(H.264+AAC) / WebM(VP9·VP8+Opus) 먹서 |
| `luts/builtin.js` | Base64 16비트 바이너리 압축 + 지연 디코딩 내장 6종 33³ LUT 번들 (약 1.69 MB) |
| `luts/*.cube` | 공개 모델 기반 6종 필름 33³ `.cube` 원본 파일 |
| `luts/manifest.json` | 내장 LUT 프로파일 정보 및 SHA-256 해시 기록 |
| `sources.html` | 데이터 출처 및 라이선스 안내 페이지 |
| `licenses/` | `spektrafilm` 라이선스 원문(CC BY-SA 4.0, GPLv3), 인용 정보, 변경 기록 |
| `qa.html` | WebGL·색 변환·Log·2D 효과·MP4/WebM 변환 등 17개 항목 브라우저 자동 검증 페이지 |

---

## 3. 사용 순서 및 주요 기능

1. **미디어 열기**: 상단 `＋ 파일 열기` 버튼 또는 뷰어에 이미지·영상을 드래그 앤 드롭합니다. 영상은 재생 버튼을 누르지 않아도 첫 프레임이 즉시 표시됩니다. (`데모 패턴`으로 바로 테스트 가능)
2. **필름 선택 / LUT 열기**: 우측 `FILM STOCK`에서 필름을 고르거나, 상단 `LUT 열기`로 외부 3D `.cube` 파일을 불러옵니다.
3. **입력 색공간 / Log 및 현상 조절 (`DEVELOP`)**:
   * **입력 색공간 / Input Space (Log)**: `sRGB / Rec.709`, `Sony S-Log3`, `Panasonic V-Log`, `Canon Log 3`, `ARRI LogC3 (EI 800)` 지원
   * **기본 · 노출**: `필름 강도 / Strength`, `노출 / Exposure`
   * **톤 · 색감**: `색온도 / Temp`, `틴트 / Tint`, `대비 / Contrast`, `하이라이트 / Highlights`, `섀도우 / Shadows`, `채도 / Saturation`
   * **필름 효과 (PNG·영상 전용)**: `필름 입자 / Grain`, `빛 번짐 / Halation`, `비네트 / Vignette` (해상도 독립 2D 블룸·중간톤 가중 입자)
4. **참조 색감 맞추기 (`REFERENCE`)**:
   * `참조 이미지 열기`로 기준 이미지를 선택합니다. (기본값은 수동 적용)
   * `참조에 맞추기` 버튼을 누르면 현재 프레임에 맞춰 보정되고 `매칭 강도 / Match Strength` 슬라이더(`0% ~ 100%`)가 활성화됩니다.
   * 원할 경우 `참조 열기·설정 변경 시 자동 맞춤 / Auto Match` 옵션을 켜면 참조 열기·필름/현상 설정 변경 시 자동으로 재계산됩니다.
5. **뷰어 조작**:
   * **전후 비교**: 노란 원 핸들을 좌우 드래그하거나 포커스 후 방향키(`←`/`→`, `Shift`로 크게 이동)로 조절합니다.
   * **확대·이동**: 마우스 휠 또는 `−`/`＋` 버튼으로 `25% ~ 800%` 확대·축소, 확대 상태에서 드래그 이동, `화면 맞춤` 버튼 또는 뷰어 더블클릭으로 초기화합니다.
   * **영상 재생**: `▶`/`Ⅱ` 버튼 또는 `Space` 키로 재생·정지, 하단 슬라이더로 프레임을 탐색합니다.
6. **내보내기**:
   * `이미지 내보내기`: 색보정·필름 효과를 적용한 전체 이미지를 **원본 해상도 PNG**로 저장합니다. (영상은 현재 프레임을 원본 크기로 저장)
   * `영상 내보내기`: 클릭 시 포맷·화질 선택 창이 열립니다. 영상 재생 없이 브라우저 내부에서 고속 변환하며, **모든 화질 단계에서 원본 해상도를 그대로 유지**합니다.
     * **저장 포맷**: `MP4 (H.264)` (기본) / `WebM (VP9 / VP8)`
     * **화질 프리셋 (YouTube·Premiere 기준 VBR)**:
       * `고화질 / High`: **15 Mbps** (Premiere / Vimeo 기준)
       * `표준 / Standard`: **8 Mbps** (YouTube 1080p 권장 · 기본값)
       * `경량 / Compact`: **3 Mbps** (SNS / 공유용)
       * `직접 입력 / Custom`: `1 ~ 100 Mbps` (`0.5` 단위) 자유 지정
     * 변환 중 진행률(`%` · 프레임 수)과 중단 버튼이 표시되며, 하단 상태바에 `파일 다시 저장` 링크도 함께 제공됩니다.
   * `LUT 저장`:
     * `전체 색보정 LUT`: 입력 Log 변환 + 노출·톤·색감 + 필름/사용자 LUT 강도 + 참조 매칭을 합친 33³ `.cube`
     * `매칭만 LUT`: 현재 참조 보정만 담은 33³ `.cube`
     * *참고*: 입자·빛 번짐·비네트는 공간/시간 효과이므로 `.cube` LUT에는 포함되지 않고 PNG·영상 내보내기에만 반영됩니다.

---

## 4. 포함된 필름 스톡

### 공개 분광 모델 기반 LUT (6종)
원저자 **Andrea Volpato**의 [spektrafilm](https://github.com/andreavolpato/spektrafilm) `0.3.4` (커밋 `3bb2c2d2801ff68b92019cf1dbcbb133d60832bc`) 프로파일을 sRGB 입출력 33³ LUT(`gain=1`, `lut_mode=True`)로 생성해 내장했습니다.

| 화면 이름 | 원본 프로파일 | 출력 경로 |
|---|---|---|
| Vision3 250D | `kodak_vision3_250d.json` | Kodak 2383 프린트 |
| Vision3 500T | `kodak_vision3_500t.json` | Kodak 2383 프린트 |
| Vision3 50D | `kodak_vision3_50d.json` | Kodak 2383 프린트 |
| Portra 400 | `kodak_portra_400.json` | Kodak Portra Endura 인화 |
| Ektar 100 | `kodak_ektar_100.json` | Kodak Portra Endura 인화 |
| Ektachrome E100 | `kodak_ektachrome_100.json` | 포지티브 필름 직접 스캔 |

> 이 LUT는 공개 데이터시트·논문 기반 시뮬레이션 모델이며, 제조사 공인 LUT 또는 실제 필름과의 완전한 일치를 의미하지 않습니다.

### FRAME 자체 추정 룩 (4종)
실측 데이터가 아닌 창작 프리셋이며 화면 이름 옆에 `(추정)`이 표기됩니다.
* `CineStill 800T (추정)` · `Velvia 50 (추정)` · `Tri-X 400 (추정)` · `Bleach Bypass (추정)`

---

## 5. 출처 및 라이선스

* **필름 프로파일·LUT (6종)**: 원저자 Andrea Volpato (`spektrafilm` 0.3.4), **CC BY-SA 4.0**. 파생 LUT 배포 시 출처·저자·수정 여부 및 동일 라이선스 조건을 유지해야 합니다. 상세 원문은 `licenses/SPEKTRAFILM_LICENSE.txt` 및 `sources.html`을 참고하세요.
* **생성 도구**: `spektrafilm` 소프트웨어 **GPLv3** (`licenses/LICENSE`). 브라우저 실행 파일에는 upstream Python 코드가 포함되지 않습니다.
* **색 공간 수식**: Björn Ottosson의 OKLab 변환식.
* **서체**: 온라인 환경에서는 Google Fonts(`Barlow Condensed`, `Noto Sans KR`)를 불러오며, 인터넷이 없어도 기본 시스템 서체로 정상 실행됩니다.

---

## 6. ver1 → ver2 주요 변경 이력 (2026-12-11)

* **영상 내보내기 전면 개편**:
  * 실시간 재생 녹화(`MediaRecorder`) → **WebCodecs 비재생 고속 변환 + 자체 MP4/WebM 먹서(`muxer.js`)**로 교체 (재생 없이 변환, 1초 잘림·저장 창 누락 해결, 오디오 트랙 자동 인코딩).
  * `영상 내보내기` 클릭 시 **포맷(`MP4` / `WebM`) · 화질(`15 / 8 / 3 Mbps` + 직접 입력)** 선택 모달 추가 (원본 해상도 유지, 4K H.264 Level 5.1 지원).
  * 브라우저 내장 소프트웨어 H.264 (`prefer-software`) + `VBR` + 1초 키프레임 우선 설정으로 PC/GPU 드라이버와 무관하게 목표 비트레이트를 정확히 유지.
  * 외부 `.cube` LUT 사용 시 영상 파일명 버그 수정, 진행률 표시·중단 버튼·재저장 링크 추가.
* **화질·렌더링 고도화**:
  * **해상도 독립 2D Halation**(2링 17탭 방사형 블룸) 및 **해상도 독립 Film Grain**(중간톤 가중치) 적용으로 미리보기↔원본 PNG 일관성 확보.
  * **WebGL 2 (`RGBA32F`)** 우선 사용 + WebGL 1 (`OES_texture_float` / `HALF_FLOAT` / 8비트) 폴백 및 GLSL `pow(0, 1/3)` 안전 처리(`safeCbrt`).
* **색보정·현상 기능 확장**:
  * **카메라 Log 입력 4종**(`Sony S-Log3`, `Panasonic V-Log`, `Canon Log 3`, `ARRI LogC3`) 추가.
  * **세부 현상 조절 6종**(`색온도`, `틴트`, `대비`, `하이라이트`, `섀도우`, `채도`) 추가 (GPU·CPU·`.cube` 내보내기 연동).
* **UX·성능 개선**:
  * 영상 파일 열기 시 재생 버튼 없이 **첫 프레임 즉시 표시**.
  * 참조 매칭 자동 맞춤 토글 추가(기본 OFF, 선택 시 자동 적용·재계산).
  * 메뉴 항목 한/영 병기 및 `이미지 내보내기` 버튼 강조 스타일 통일.
  * 정지 이미지 유휴 `requestAnimationFrame` 루프 제거 및 빈 MIME 확장자 폴백 추가.
  * 내장 LUT 번들(`luts/builtin.js`) 경량화 (`6.9 MB → 1.69 MB`, 약 75% 감소, 양자화 최대 오차 `7.63e-6`).
  * 전체 소스 코드 포맷팅 정리 및 `qa.html` 17개 항목 자동 검증 통과(`PASS`).
