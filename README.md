# Maple Pocket

개인용 메이플스토리(KMS) 캐릭터 관리 도구입니다. 넥슨 공식 Open API로 자신의 캐릭터를 조회하고 별칭, 메모, 즐겨찾기, 목표 레벨을 관리합니다. 넥슨의 공식 서비스가 아닙니다.

## v0.2.0 — 웹 우선 / Android PWA

- PC 웹·Android 모바일 웹에서 실제 캐릭터 조회
- 개인 접속 코드 로그인, HttpOnly 세션 쿠키 (7일), 같은 출처 쓰기 요청 검증
- NEXON API Key와 저장소 자격 증명은 서버 환경 변수에만 존재
- Vercel Node.js Functions + 전용 **Private Blob** 저장소
- 목록/외형/경험치의 단계별 조회, 동시 상세 요청 3개
- 개인 별칭/메모/즐겨찾기/목표를 PC·모바일 웹에서 공유
- 저장소 ETag 조건부 갱신으로 서로 다른 캐릭터의 동시 편집 보존
- 반응형 라이트/다크 UI, 홈 화면 설치용 PWA manifest 및 아이콘
- 인증되지 않은 방문자는 예시 데이터만 확인 (실제 데이터 접근 불가)
- 네이티브 Android 앱은 기존 Expo 독립 모드 유지. 아직 서버 계정과 네이티브 SQLite를 연결하지 않음.

## 운영 환경 구축 (Vercel)

1. GitHub의 `wsxqead/maple-pocket` 저장소로 Vercel 프로젝트를 연결합니다. 프레임워크는 Other, 빌드 명령은 `npm run build:web`, 출력 폴더는 `dist`입니다. `vercel.json`에 정의되어 있습니다.
2. Vercel Storage에서 프로젝트 전용 **Private** Blob 저장소를 만들고 Production 환경에 연결합니다. 다른 앱이나 공개 store를 공유하지 마세요. Vercel이 `BLOB_STORE_ID` 또는 `BLOB_READ_WRITE_TOKEN`을 설정합니다.
3. Settings → Environment Variables에서 **Production만** 다음 두 Secret 변수를 등록합니다.

| 이름 | 값 |
|---|---|
| `NEXON_API_KEY` | 본인 계정에서 발급한 메이플스토리 API Key |
| `MAPLE_ACCESS_CODE` | 앱 전용 32바이트 난수 접속 코드 (32자 이상, 공백 없음) |

접속 코드를 기존 로그인 비밀번호 대신 별도로 생성하고 비밀번호 관리자에 저장하세요. 예:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

키나 접속 코드의 실제 값은 Git, 채팅, 로그, 브라우저 저장소에 노출하지 마세요. `EXPO_PUBLIC_` 접두사도 사용하지 않습니다. 설정 변경 후 Production을 재배포하세요.

4. 웹에서 설정 → 개인 접속 코드 로그인 → 동기화를 누릅니다. Android Chrome에서 홈 화면에 추가 또는 앱 설치로 실행할 수 있습니다.

실제 키가 아직 설정되지 않았거나 비공개 저장소가 연결되지 않은 환경의 API는 로그인/조회가 차단되고 예시 모드만 표시합니다. 접속 코드는 강한 무작위 값이어야 하며 일반적인 짧은 비밀번호용 인증 서비스는 아닙니다. 네트워크 접속이 필요하며 PWA는 실제 캐릭터 정보를 오프라인 캐시하지 않습니다.

### 데이터 및 보안 정책

- `/api/pocket`만 실제 캐릭터를 읽거나 바꿀 수 있습니다. 응답은 `private, no-store`입니다.
- 서버는 Key를 `https://open.api.nexon.com/maplestory/v1/character/list`, `/character/basic`의 인증 헤더로만 전송합니다. 사용자 입력으로 대상 URL을 변경할 수 없습니다.
- 실제 로스터와 메모는 프로젝트 전용 Private Blob의 JSON에 저장됩니다. 브라우저 로컬 저장소에는 예시 데이터/화면 테마만 남습니다.
- 자동으로 공유되는 대상은 **PC 웹 ↔ Android 모바일 웹/PWA**입니다. 다른 기기의 변경은 새로고침 또는 설정 → 다른 기기 변경 불러오기로 확인합니다.
- 계정 ID와 OCID 조합으로 메모를 연결합니다. OCID 변경 시 기존 메모는 잘못 자동 연결하지 않으며 수동 이전은 후속 작업입니다.
- 로스터 동기화와 캐릭터별 메모 저장은 ETag를 사용해 조건부로 갱신합니다. 같은 캐릭터의 동시 편집은 마지막으로 저장된 변경이 적용됩니다.
- 30일 이상 경과한 공식 API 데이터를 표시하지 않고 조회 시 오래된 로스터를 제거합니다. 사용자가 새로 동기화해야 합니다. 장기간 미접속에 대한 주기적 갱신 작업은 아직 없습니다.
- 접속 코드를 교체하면 기존 세션이 모두 무효화됩니다. 로그아웃은 현재 브라우저의 세션만 종료합니다.
- 공개 GitHub 저장소에 실제 캐릭터 데이터나 API Key를 저장하지 않습니다. 별도 백업/데이터 내보내기는 추후 기능입니다.

## 개발 환경

Node.js 22.18 이상(권장 24), npm 설치:

```bash
git clone https://github.com/wsxqead/maple-pocket.git
cd maple-pocket
npm ci
npm run web
```

위 명령은 웹 UI 개발 서버입니다. 실제 서버를 함께 확인하려면 Vercel 프로젝트 연결 이후 `npx vercel dev`를 사용하고 서버 환경 변수를 로컬에 안전하게 설정하세요. 실제 Key 없이 테스트할 경우 `npm run test:web`는 모의 API 및 인메모리 저장소를 사용합니다.

### Android 네이티브 독립 모드

```bash
npm start
```

Expo SDK 54 호환 환경에서 실행합니다. 네이티브에서는 넥슨 키가 SecureStore에 저장되고 계정 관리 데이터는 SQLite에 저장됩니다. 웹 서버와 네이티브의 데이터는 아직 별도입니다. 일반 이용에는 홈 화면에 설치한 PWA를 권장합니다.

Android APK 빌드는 필요할 때 EAS preview profile을 사용할 수 있습니다. EAS 프로젝트 연결, 서명 및 실기기 설치 검증은 아직 수행하지 않았습니다.

## 테스트

```bash
npm test
npm run typecheck
npx expo install --check
npm run build:web
npm run build:android-bundle
npx playwright install chromium
npm run test:web
```

`PLAYWRIGHT_CHROMIUM_EXECUTABLE` 환경 변수로 시스템 Chromium 실행 파일을 지정할 수 있습니다. 테스트는 예시/모의 계정 데이터만 사용합니다. 실제 넥슨 API와 Vercel Blob 쓰기는 운영 환경 변수를 설정한 다음 별도 확인합니다.

## 후속 후보

- 유니온 및 링크 스킬 보유/미육성 직업
- 일일/주간 숙제, 보스 체크리스트
- 전투력·장비 상세, 성장 기록
- 네이티브 앱과 서버 계정 통합, 내보내기/백업

Data based on NEXON Open API.
