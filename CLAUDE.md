# Slacord 프로젝트 메모리

## 1. 프로젝트 요약

### 프로젝트 개요

- **프로젝트명**: Slacord (팀 올인원 협업 툴)
- **목적**: 포퐁팀 내부 사용 -> 외부 SaaS 확장 예정
- **형태**: 모노레포 (Yarn Workspaces)
- **서버**: Mac mini (kscold.iptime.org:2022) - 자체 호스팅
- **패키지 매니저**: Yarn (필수, npm 사용 금지)

### 패키지 구성

```
slacord/
├── packages/
│   ├── server/          # @slacord/server - NestJS 백엔드 (포트 8082)
│   └── web/             # @slacord/web    - Next.js 프론트엔드 (포트 3002)
├── package.json         # 루트 워크스페이스
└── CLAUDE.md
```

### 개발 로드맵

- Phase 1 (완료): 채팅 MVP - 팀/채널/실시간 메시지 (auth, team, channel, message 4개 모듈)
- Phase 2 (현재): GitHub Webhook 연동, 이슈 트래커, 팀원 프레즌스, 공지, 문서/위키
- Phase Future: Electron 앱 (web 패키지와 코드 공유)

### 핵심 설계 원칙

- **순수 MongoDB 저장**: Slack/Discord relay 없음. 모든 데이터는 MongoDB에 직접 저장
- **Discord 연결**: 나중에 채팅 내용 가져오기(import) 선택적 기능으로만 추가
- **이모지 금지**: 코드 및 주석에 이모지 사용 금지
- **컴포넌트 100줄 제한**: 프론트 컴포넌트는 100줄 이하로 유지

---

## 2. 백엔드 아키텍처 (packages/server)

### 기술 스택

- **프레임워크**: NestJS 11 + TypeScript 5
- **DB**: MongoDB (Mongoose 9)
- **인증**: JWT + Passport.js
- **실시간**: Socket.IO (채팅)
- **문서화**: Swagger/OpenAPI

### 헥사고날 아키텍처 (Ports & Adapters)

```
src/
├── modules/
│   ├── auth/
│   │   ├── domain/
│   │   │   ├── user.entity.ts       # 순수 도메인 엔티티
│   │   │   └── auth.port.ts         # IUserRepository 인터페이스 (Port)
│   │   ├── application/
│   │   │   └── use-cases/
│   │   │       ├── login.use-case.ts
│   │   │       └── register.use-case.ts
│   │   ├── infrastructure/
│   │   │   ├── persistence/
│   │   │   │   ├── user.schema.ts      # MongoDB 스키마
│   │   │   │   └── user.repository.ts  # IUserRepository 구현체 (Adapter)
│   │   │   └── http/
│   │   │       └── auth.controller.ts
│   │   └── auth.module.ts
│   │
│   ├── team/              # 팀(워크스페이스) 도메인
│   ├── channel/           # 채팅 채널 도메인
│   └── message/           # 채팅 메시지 도메인 (Socket.IO gateway 포함)
│
├── shared/
│   ├── guards/
│   │   └── jwt-auth.guard.ts
│   ├── decorators/
│   │   └── current-user.decorator.ts
│   └── strategy/
│       └── jwt.strategy.ts
│
└── app.module.ts
```

### 레이어 규칙

| 레이어 | 역할 | 의존 방향 |
|--------|------|----------|
| domain | 순수 엔티티 + Port(인터페이스) | 외부 의존 없음 |
| application/use-cases | 비즈니스 로직 | domain만 의존 |
| infrastructure/persistence | DB 구현체 (Adapter) | domain Port 구현 |
| infrastructure/http | REST 컨트롤러 | use-cases 의존 |

### API 라우트

```
POST /api/auth/register       # 회원가입
POST /api/auth/login          # 로그인
GET  /api/auth/me             # 내 정보

GET  /api/team                # 내 팀 목록
POST /api/team                # 팀 생성
POST /api/team/:slug/join     # 팀 참여

GET  /api/team/:teamId/channel        # 채널 목록
POST /api/team/:teamId/channel        # 채널 생성

GET  /api/channel/:channelId/message  # 메시지 조회 (커서 페이지네이션)

GET  /api/docs                # Swagger UI
```

### Socket.IO 이벤트 (namespace: /chat)

| 이벤트 (수신) | 설명 |
|---------------|------|
| join_channel | 채널 입장 |
| leave_channel | 채널 퇴장 |
| send_message | 메시지 전송 (DB 저장 + 브로드캐스트) |
| typing | 타이핑 표시 |

| 이벤트 (발신) | 설명 |
|---------------|------|
| joined_channel | 입장 완료 |
| new_message | 새 메시지 수신 |
| user_typing | 타이핑 중 사용자 |

### Repository/Port 패턴

- Port(인터페이스)는 `domain/` 디렉토리에 위치
- Adapter(구현체)는 `infrastructure/persistence/` 에 위치
- DI 토큰은 `Symbol('IXxxRepository')` 형태로 사용
- Use-case에서 repository 인터페이스 import 시 반드시 `import type` 사용

```typescript
// 올바른 예: use-case에서 port import
import type { IUserRepository } from '../../domain/auth.port';
import { USER_REPOSITORY } from '../../domain/auth.port';

// 모듈에서 DI 바인딩
{ provide: USER_REPOSITORY, useClass: UserRepository }
```

---

## 3. 프론트엔드 아키텍처 (packages/web)

### 기술 스택

- **프레임워크**: Next.js 16 + TypeScript
- **상태관리**: Zustand
- **실시간**: Socket.IO client
- **UI**: shadcn/ui + Tailwind CSS v4
- **아키텍처**: FSD (Feature-Sliced Design)

### FSD 구조

```
src/
├── features/        # 기능 단위 슬라이스 (auth, chat, channel, workspace)
│   └── [feature]/
│       ├── ui/      # 컴포넌트 (각 파일 100줄 이하 엄수)
│       ├── model/   # 상태 (zustand store)
│       └── api/     # API 호출
├── entities/        # 도메인 타입 정의 (message, channel, user)
├── shared/          # 공용 UI, lib, hooks
└── widgets/         # 페이지 조립용 복합 컴포넌트
```

### 컴포넌트 100줄 제한 규칙

- 모든 컴포넌트 파일은 100줄 이하
- 초과 시 하위 컴포넌트로 분리
- shadcn/ui 컴포넌트는 래퍼만 작성

---

## 4. 환경 설정

### 백엔드 환경변수 (packages/server/.env)

```bash
PORT=8082
NODE_ENV=development
MONGODB_URI=mongodb://localhost:27017/slacord
JWT_SECRET=your-jwt-secret
```

### 개발 명령어

```bash
# 루트에서 실행
yarn dev:server      # 백엔드 개발 서버
yarn dev:web         # 프론트 개발 서버
yarn build:server    # 백엔드 빌드
yarn build:web       # 프론트 빌드

# 백엔드 단독
cd packages/server
yarn start:dev       # 개발 서버
yarn build           # 빌드
yarn typecheck       # 타입 체크
```

---

## 5. 코드 규칙

### 절대 원칙

- **Yarn 필수**: npm 사용 금지
- **이모지 금지**: 코드, 주석, 로그에 이모지 사용 금지
- **컴포넌트 100줄 제한**: 프론트 컴포넌트 파일 100줄 이하
- **도메인 독립성**: 도메인 간 직접 서비스 import 금지
- **TypeScript Strict**: 타입 안전성 최우선
- **한국어 주석**: 비즈니스 로직 주석은 한국어

### 에러 처리 표준

```typescript
// 올바른 에러 처리
if (!user?.userId) {
    throw new BadRequestException('사용자 정보가 올바르지 않습니다.');
}

// 404 사용 최소화 - BadRequestException 우선
```

### 로깅 컨벤션

런타임 로그(`logger.log/warn/error`)는 **영어**로 작성. 코드 주석 및 JSDoc은 한국어.

```typescript
// 올바른 예 - 런타임 로그는 영어
logger.log('[sendMessage] Message saved: channelId=xxx');
logger.error('[handleMessage] Failed to process message', error.stack);
logger.log('Server running on port 8082');

// 잘못된 예 - 런타임 로그에 한국어
logger.log('[sendMessage] 메시지 전송 완료: channelId=xxx');
logger.log('서버 실행 중: 8082포트');
```

---

## 6. 커밋 컨벤션

```
형식: <scope>(<domain>): <설명>

scope:
  feat     - 새 기능
  fix      - 버그 수정
  refactor - 리팩토링 (기능 변경 없음)
  chore    - 빌드, 설정, 패키지 변경
  docs     - 문서 변경

domain (괄호 안):
  backend  - 백엔드 전용 변경
  frontend - 프론트엔드 전용 변경
  생략     - 양쪽 모두 해당

예시:
  feat(backend): GitHub Webhook 알림 모듈 추가
  feat(frontend): 칸반 보드 UI 구현
  fix(backend): 메시지 페이지네이션 커서 오류 수정
  chore: socket.io-client, zustand 패키지 설치
  refactor(backend): message 모듈 reactions 필드 추가
```
