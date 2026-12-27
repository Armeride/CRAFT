import { uiKo } from './copy.js';
import { manualKo } from './manual-copy.js';
import { domainKo } from './domain-copy.js';
import { phase7Ko } from './phase7-copy.js';
import { agentKo } from './agent-copy.js';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';

export const ko = {
  'proposal.title': '출처별 제안 검토',
  'proposal.source': '출처 필터',
  'proposal.all': '모든 출처',
  'proposal.unknown': '출처 미확인',
  'proposal.choose': '검토할 제안',
  'proposal.open': '제안 선택',
  'proposal.add': '리비전 추가',
  'proposal.select': '채택 기록',
  'proposal.parent': '부모 리비전',
  'proposal.input': '입력 원문',
  'proposal.pins': '고정 출처와 참조',
  'proposal.body': '제안 본문',
  'proposal.before': '부모 본문',
  'proposal.fields': '속성 변경 전후',
  'proposal.check': '이 리비전을 채택할 경우',
  'proposal.impact': '역참조와 영향 경로',
  'proposal.history': '사용자 결정 이력',
  'proposal.record': '이 제안에 검토 기록',
  'proposal.decision': '검토 결과',
  'proposal.current': '입력 일치',
  'proposal.old': '재확인 필요',
  'proposal.none': '기록 없음',
  'proposal.new': '부모가 없는 첫 리비전입니다.',
  'proposal.other': '기타 리비전·시퀀스',
  'proposal.hint': '제안을 열어도 편집 중인 본문과 속성은 유지됩니다. 검토 기록은 채택과 통합을 변경하지 않습니다.',
  'relation.replaces': '대체',
  'proposal.blocking': '차단 전파',
  'proposal.advisory': '참고 전파',
  'proposal.noPropagation': '전파 없음',
  'passage.raw': 'Markdown 원문', 'passage.outline': '목차', 'passage.pin': '선택 구간으로 요청',
  'passage.hint': '저장된 초안에서 수정할 부분을 드래그하거나 Shift와 방향키로 선택하세요.',
  'passage.range': '코드 포인트 [{{start}}, {{end}})', 'passage.clear': '구간 해제',
  'passage.stale': '초안이 바뀌었습니다. 아래 구절을 확인한 뒤 현재 초안에서 다시 선택하세요.',
  'passage.compare': '구간 비교', 'passage.before': '실행 전 초안', 'passage.after': '제안 원문',
  'passage.read': '작업본 열람 범위', 'passage.unread': '미열람', 'passage.missing': '확인할 필수 근거 {{count}}개',
  ...uiKo, ...manualKo, ...agentKo, ...phase7Ko, ...domainKo,
  'app.workspace': '창작 작업실', 'app.preview': 'UI 초안 03', 'app.local': '로컬 작업 공간',
  'nav.library': '지식 탐색', 'nav.all': '모든 요소', 'nav.world': '세계와 설정', 'nav.changes': '사건과 변화', 'nav.scenarios': '조건과 가정', 'nav.work': '작업', 'nav.tasks': '작업 초안', 'nav.diagnostics': '검토할 항목',
  'project.open': '프로젝트 열기', 'project.select': '프로젝트 선택', 'project.example': '예시 프로젝트', 'project.dialog': '로컬 프로젝트 열기', 'project.path': 'Git 프로젝트 폴더', 'project.pathHint': 'project.yaml이 있는 Git 저장소의 전체 경로를 입력하세요.', 'project.opening': '프로젝트를 여는 중…',
  'baseline.label': '채택 기준', 'baseline.selected': '채택본', 'baseline.unselected': '미채택 초안',
  'search.label': '프로젝트 검색', 'search.placeholder': '이름이나 본문으로 검색…', 'search.submit': '검색', 'search.clear': '검색 지우기', 'search.results': '검색 결과', 'search.none': '일치하는 요소가 없습니다.', 'search.hint': '짧은 이름은 정확하게, 본문은 3글자 이상으로 검색해 보세요.',
  'list.empty': '이 분류에는 아직 요소가 없습니다.', 'items_one': '{{count, number}}개 요소', 'items_other': '{{count, number}}개 요소',
  'doc.content': '본문', 'doc.references': '참조와 영향', 'doc.revisions': '리비전', 'doc.empty': '왼쪽에서 요소를 선택하세요.', 'doc.properties': '기록된 초기 상태', 'doc.propertiesHint': '정의에 기록된 값입니다. 조건을 평가한 결과는 아직 제공하지 않습니다.', 'doc.field': '필드', 'doc.value': '값', 'doc.unknown': '미기록', 'doc.tick': '기준 시점 {{tick, number}}', 'doc.condition': '변화 정의', 'doc.scenario': '가정 입력', 'doc.occurrence': '발생 기록', 'doc.definition': '상태 정의', 'doc.source': '원본 정보', 'doc.noBody': '아직 작성된 본문이 없습니다.',
  'inspector.title': '문서 살펴보기', 'inspector.links': '연결된 요소', 'inspector.impact': '영향을 받는 요소', 'inspector.noLinks': '연결된 요소가 없습니다.', 'inspector.noImpact': '현재 기준에서 이 요소를 참조하는 요소가 없습니다.', 'inspector.details': '문서 정보', 'inspector.status': '직접 상태', 'inspector.scope': '적용 범위', 'inspector.allScope': '공통', 'inspector.created': '작성일', 'inspector.checks': '검토 상태', 'inspector.needsReview': '사용자 검토 필요', 'inspector.reviewed': '유효한 검토 기록 있음', 'inspector.blockers': '의존 관계 확인 필요', 'inspector.directHint': '직접 상태와 의존 관계에서 파생된 진단을 구분합니다.',
  'refs.outgoing': '이 문서가 참조하는 요소', 'refs.incoming': '이 문서를 참조하는 요소', 'refs.path': '원인 경로', 'refs.truncated': '표시 한도에 도달했습니다.',
  'relation.depends_on': '적용 의존', 'relation.related_to': '관련', 'relation.cites': '인용', 'relation.evidence': '근거', 'relation.compares': '비교', 'relation.contradicts': '상충', 'relation.supersedes': '대체',
  'status.draft': '초안', 'status.discussing': '논의 중', 'status.in_review': '검토 중', 'status.approved': '승인됨', 'status.deprecated': '폐기됨',
  'kind.location': '장소', 'kind.item': '아이템', 'kind.document': '문서', 'kind.world.fact': '설정', 'kind.narrative.character': '인물', 'kind.narrative.scene': '장면', 'kind.narrative.state_event': '상태 사건', 'kind.state_model.definition': '상태 정의', 'kind.state_model.transition': '변화 규칙', 'kind.state_model.occurrence': '발생 기록', 'kind.state_model.scenario': '가정', 'kind.game.system': '게임 규칙', 'kind.game.item': '아이템', 'kind.other': '요소',
  'revisions.title': '이 요소의 리비전', 'revisions.hint': '현재 기준의 채택본은 유지됩니다. 다른 리비전은 별도로 살펴볼 수 있습니다.', 'revisions.compare': '채택본과 비교', 'revisions.diff': '채택본과의 차이', 'revisions.added': '추가된 본문', 'revisions.removed': '이전 본문', 'revisions.metadata': '변경된 속성', 'revisions.same': '본문에 차이가 없습니다.', 'revisions.parent': '부모: {{parents}}',
  'diagnostics.title': '검토할 항목', 'diagnostics.subtitle': '현재 채택 기준의 의존 관계와 검토 기록을 확인합니다.', 'diagnostics.count_one': '{{count, number}}개 항목을 확인하세요', 'diagnostics.count_other': '{{count, number}}개 항목을 확인하세요', 'diagnostics.empty': '현재 기준에서 발견된 검토 항목이 없습니다.', 'diagnostics.blocking': '승인 전 확인', 'diagnostics.advisory': '참고', 'diagnostics.details': '진단 근거',
  'diagnostic.APPROVAL_STATUS_REQUIRED': '아직 승인되지 않은 요소입니다.', 'diagnostic.REVIEW_REQUIRED': '현재 내용과 입력을 확인한 사용자 검토가 필요합니다.', 'diagnostic.UNRESOLVED_DEPENDENCY': '미확정 자료에 의존하고 있습니다. 원인 경로를 확인하세요.', 'diagnostic.ADVISORY_DEPENDENCY': '참고 의존 관계에 확인할 사항이 있습니다.', 'diagnostic.BASELINE_DEPENDENCY_MISMATCH': '적용 참조가 현재 채택 기준의 리비전과 다릅니다.', 'diagnostic.BLOCKING_DEPENDENCY_CYCLE': '적용 의존 관계가 순환합니다.', 'diagnostic.NEW_APPROVED_REVISION': '새로운 승인 리비전이 있습니다.', 'diagnostic.NEW_REVISION': '새로운 후속 리비전이 있습니다.', 'diagnostic.DIVERGENT_REVISIONS': '서로 갈라진 리비전을 검토하세요.', 'diagnostic.SCOPE_MISMATCH': '적용 범위가 일치하지 않습니다.', 'diagnostic.generic': '확인이 필요한 진단입니다: {{code}}',
  'draft.title': '작업 초안', 'draft.subtitle': '별도 작업 공간에서 생각을 발전시켜 보세요.', 'draft.goal': '이번 작업의 목표', 'draft.goalDefault': '「{{title}}」의 설정 보완', 'draft.save': '초안 저장', 'draft.saving': '저장 중…', 'draft.saved': '로컬 작업 파일에 저장됨', 'draft.unsaved': '저장하지 않은 변경 있음', 'draft.editor': '초안 본문', 'draft.restore': '이전 작업 초안 열기',
  'common.cancel': '취소', 'common.close': '닫기', 'common.loading': '자료를 불러오는 중…', 'common.refresh': '새로 고침', 'common.empty': '표시할 자료가 없습니다.', 'common.details': '자세히 보기', 'common.localOnly': '이 컴퓨터에 보존', 'common.skip': '본문으로 바로가기', 'common.menu': '탐색 메뉴',
  'freshness.fresh': '원본과 동기화됨', 'freshness.stale': '원본이 변경됨', 'freshness.invalid_source': '원본 확인 필요', 'freshness.rebuilding': '색인 갱신 중',
  'errors.AUTH_REQUIRED': '세션이 만료되었습니다. 화면을 새로 고쳐 주세요.', 'errors.BASE_CHANGED': '기준 자료가 바뀌었습니다. 다시 불러온 뒤 확인하세요.', 'errors.SOURCE_CHANGED': '조회 중 자료가 바뀌었습니다. 다시 시도하세요.', 'errors.FILE_CHANGED_EXTERNALLY': '다른 곳에서 초안을 수정했습니다. 현재 입력은 유지되며 덮어쓰지 않았습니다.', 'errors.WORKTREE_BUSY': '다른 작업이 진행 중입니다. 잠시 뒤 다시 시도하세요.', 'errors.CONTEXT_FORBIDDEN': '이 작업 공간에 접근할 수 없습니다.', 'errors.PROJECT_NOT_READY': '이 프로젝트는 현재 열 수 없습니다. Git과 파일 검증 상태를 확인하세요.', 'errors.REQUEST_INVALID': '입력 형식을 확인해 주세요.', 'errors.REQUEST_FAILED': '요청을 처리하지 못했습니다. 입력과 프로젝트 상태를 확인하세요.',
} as const;
export function initialLocale(saved: string | null, languages: readonly string[]): 'ko' | 'en' { if (saved === 'ko' || saved === 'en') return saved; for (const lang of languages) { const base = lang.toLowerCase().split('-')[0]; if (base === 'ko' || base === 'en') return base; } return 'ko'; }
export const i18n = i18next.createInstance();
export async function setupI18n(locale: 'ko' | 'en', loadEnglish: () => Promise<Record<keyof typeof ko, string>>) {
  const backend = {
    type: 'backend',
    callbackApi: true,
    init() { /* The catalog URL is supplied by the web entry point. */ },
    read(language, _namespace, done) {
      if (language !== 'en') { done(null, {}); return; }
      void loadEnglish().then(data => { done(null, data); }, (error: unknown) => { done(error instanceof Error ? error : new Error(String(error)), false); });
    },
  } satisfies import('i18next').BackendModule;
  await i18n.use(backend).use(initReactI18next).init({
    lng: locale, fallbackLng: 'ko', supportedLngs: ['ko', 'en'],
    resources: { ko: { translation: ko } }, partialBundledLanguages: true,
    keySeparator: false, interpolation: { escapeValue: false }, returnNull: false,
  });
}
