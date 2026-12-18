# Maple Pocket

개인용 메이플스토리(KMS) 캐릭터 관리 앱입니다. 넥슨의 공식 Open API를 활용하여 내가 보유한 캐릭터의 목록을 한눈에 보고, 별칭과 메모를 붙여 관리합니다. 넥슨 또는 메이플스토리의 공식 앱은 아닙니다.

## 첫 버전 (v0.1.0)

- 본인 명의 NEXON Open API Key로 캐릭터 목록을 불러오고, 메이플 계정·월드별로 구분
- 캐릭터 외형 이미지, 직업, 레벨, 경험치 비율, 길드 정보를 조회
- 닉네임·직업·별칭·메모 검색, 월드/계정/분류/즐겨찾기 필터, 레벨/닉네임/직업 정렬
- 본캐, 부캐, 보스돌이, 유니온, 육성 예정 분류 및 개인 별칭·메모·즐겨찾기
- 목표 레벨 설정 및 목표 진행 현황
- 디바이스 로컬 저장, 라이트/다크 테마, 예시 데이터 독립 모드

> 데이터는 넥슨 API의 갱신 시점에 따라 게임 화면과 차이가 날 수 있습니다. API Key는 본인 모바일 앱에서 등록하세요. 소스 코드나 Git에 키를 넣지 마세요.

## 실행

Node.js 22.18 이상(권장 24), npm을 설치한 뒤:

```bash
git clone https://github.com/wsxqead/maple-pocket.git
cd maple-pocket
npm ci
npm start
```

Expo SDK 54를 지원하는 Expo Go 또는 SDK 54 개발 빌드로 실행할 수 있습니다. 현재 Expo Go가 SDK 54를 지원하지 않는다면 Android에서 호환 버전을 설치하거나 EAS 개발/프리뷰 빌드를 사용하세요.

### PC에서 UI 확인 (예시 데이터 전용)

```bash
npm run web
```

웹은 브라우저에서 UI, 별칭/메모 편집, 목표 기능을 체험하기 위한 전용 모드입니다. 실제 API Key를 브라우저에서 요구하거나 저장하지 않습니다. 실제 계정 연동은 Android/iOS 모바일 앱에서 이용하세요.

### Android 개인 설치 APK

Expo 계정 및 EAS 프로젝트 설정 후:

```bash
npx eas-cli login
npx eas-cli build:configure
npx eas-cli build --platform android --profile preview
```

이 명령은 EAS 빌드 서비스 및 계정의 정책/한도를 따르며 현재 저장소에 서명 키를 넣지 않습니다. Android 패키지명은 초기 제안인 `com.maplepocket.app`입니다. EAS 프로젝트 연결 및 실제 APK 설치 검증은 아직 수행하지 않았습니다.

## 실제 캐릭터 연동

1. [NEXON Open API](https://openapi.nexon.com/game/maplestory/)에서 본인 넥슨 계정으로 메이플스토리용 키를 발급합니다.
2. 모바일 앱 설정에서 발급한 키를 입력하고 등록 및 연동을 누릅니다.
3. 캐릭터 목록을 먼저 읽은 뒤 외형과 경험치 등의 상세 정보를 최대 3개의 동시 호출로 조회합니다.
4. 목록에서 닉네임을 탭해 관리용 별칭/분류/목표/메모를 등록합니다.

API는 `https://open.api.nexon.com/maplestory/v1/character/list` 및 `/character/basic`을 사용합니다. 인증 헤더는 `x-nxopen-api-key`입니다. 본인의 키로만 전체 캐릭터 목록을 확인할 수 있습니다.

## 구조와 저장 정책

- Expo SDK 54 / React Native / TypeScript
- 네이티브: expo-sqlite(로스터·메모), expo-secure-store(키). 모바일 키를 웹에 복제하지 않음.
- 웹: 예시 모드, 로컬 스토리지(예시 캐릭터 관련 메모만 저장).
- 외부 서버나 로그인 구축 없음. 여러 메이플 계정은 하나의 넥슨 키에 들어 있는 계정 목록을 구분합니다. 여러 넥슨 키를 동시에 등록하는 기능은 후속 과제입니다.
- 계정 ID와 OCID 조합으로 메모를 연결합니다. OCID 자체가 바뀔 경우 기존 메모를 자동으로 잘못 연결하지 않습니다. 기존 메모는 로컬에 남고 수동 이전 기능은 추후 추가할 예정입니다.
- API 결과는 30일 이상된 데이터를 표시하지 않습니다. 앱에서 동기화하여 최신 데이터를 가져와야 합니다. 게임 데이터는 기기의 SQLite에만 저장되고 별도 서버로 전송하지 않습니다. 키는 넥슨 API 요청에만 사용됩니다.
- 데이터 및 메모는 이 기기에만 저장됩니다. 앱 삭제 시 손실될 수 있으며 기기 간 동기화/백업은 아직 제공하지 않습니다.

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

시스템 Chromium을 사용할 때는 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 환경 변수에 실행 파일 경로를 지정할 수 있습니다. PC UI 테스트에는 Python 3의 http.server를 사용합니다. 실제 API Key 없이 모의 응답으로 API와 모델 테스트를 검증합니다. 실계정 연동 및 Android/iOS 기기 검증은 별도로 필요합니다.

## 후속 후보

- 유니온/링크 스킬 보유 현황과 미육성 직업
- 일일/주간 숙제 및 보스 체크리스트
- 전투력·장비 상세, 성장 변화 기록
- 기기 간 데이터 백업 및 복원, 여러 넥슨 계정 프로필

Data based on NEXON Open API.
