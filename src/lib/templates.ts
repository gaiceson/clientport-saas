import type { ChecklistType, InvoiceKind } from "@/db/schema";
import type { Locale } from "@/lib/i18n/dictionaries";

type Text = Record<Locale, string>;

export type ProjectTemplate = {
  key: string;
  name: Text;
  summary: Text;
  checklist: { title: Text; description: Text; type: ChecklistType }[];
  milestones: { title: Text; description: Text }[];
  /** Share of the project budget per invoice. Percentages sum to 100. */
  invoices: { label: Text; kind: InvoiceKind; percent: number }[];
};

const standardInvoices: ProjectTemplate["invoices"] = [
  { label: { en: "Deposit", ko: "계약금" }, kind: "deposit", percent: 30 },
  { label: { en: "Interim payment", ko: "중도금" }, kind: "interim", percent: 40 },
  { label: { en: "Final payment", ko: "잔금" }, kind: "final", percent: 30 },
];

export const TEMPLATES: ProjectTemplate[] = [
  {
    key: "web",
    name: { en: "Website build", ko: "웹 제작" },
    summary: {
      en: "Brand assets, site content and access details, then design and launch sign-offs.",
      ko: "브랜드 자료, 사이트 콘텐츠, 접속 정보를 받고 디자인과 오픈 단계를 승인받습니다.",
    },
    checklist: [
      {
        title: { en: "Upload your logo files", ko: "로고 파일 업로드" },
        description: { en: "Vector formats (SVG, AI, EPS) work best.", ko: "벡터 형식(SVG, AI, EPS)이 가장 좋습니다." },
        type: "file",
      },
      {
        title: { en: "Upload your business registration", ko: "사업자등록증 업로드" },
        description: {
          en: "Needed for the contract and tax invoice.",
          ko: "계약서와 세금계산서 발행에 필요합니다.",
        },
        type: "file",
      },
      {
        title: { en: "Describe your business in a few sentences", ko: "사업 소개를 몇 문장으로 작성" },
        description: {
          en: "Who you serve, what you sell, and what makes you different.",
          ko: "주요 고객, 판매하는 것, 차별점을 적어 주세요.",
        },
        type: "text",
      },
      {
        title: { en: "Share domain and hosting access", ko: "도메인·호스팅 접속 정보 공유" },
        description: {
          en: "Registrar name and how we should request access. Do not paste passwords here.",
          ko: "등록 업체명과 접근 권한 요청 방법을 적어 주세요. 비밀번호는 입력하지 마세요.",
        },
        type: "text",
      },
      {
        title: { en: "Confirm the sitemap we sent", ko: "전달드린 사이트맵 확인" },
        description: { en: "Mark as done once the page list looks right.", ko: "페이지 구성이 맞으면 완료로 표시해 주세요." },
        type: "confirm",
      },
    ],
    milestones: [
      {
        title: { en: "Wireframes", ko: "와이어프레임" },
        description: { en: "Page structure before visual design.", ko: "시각 디자인 전 페이지 구조입니다." },
      },
      {
        title: { en: "Visual design", ko: "시각 디자인" },
        description: { en: "Homepage and key page designs.", ko: "홈과 주요 페이지 디자인입니다." },
      },
      {
        title: { en: "Staging site", ko: "스테이징 사이트" },
        description: { en: "The built site on a private URL.", ko: "비공개 주소에서 확인하는 완성 사이트입니다." },
      },
      {
        title: { en: "Launch", ko: "오픈" },
        description: { en: "Final approval before going live.", ko: "실서비스 전 최종 승인입니다." },
      },
    ],
    invoices: standardInvoices,
  },
  {
    key: "branding",
    name: { en: "Brand identity", ko: "브랜딩" },
    summary: {
      en: "A brand questionnaire and references, then direction, logo and guideline sign-offs.",
      ko: "브랜드 질문지와 레퍼런스를 받고 방향성, 로고, 가이드라인을 승인받습니다.",
    },
    checklist: [
      {
        title: { en: "Tell us about your brand", ko: "브랜드 소개 작성" },
        description: {
          en: "Mission, audience, and three words you want people to associate with you.",
          ko: "미션, 타깃 고객, 그리고 떠올랐으면 하는 단어 세 가지를 적어 주세요.",
        },
        type: "text",
      },
      {
        title: { en: "Upload existing brand assets", ko: "기존 브랜드 자료 업로드" },
        description: { en: "Current logo, colors, fonts, past materials.", ko: "현재 로고, 컬러, 폰트, 기존 제작물." },
        type: "file",
      },
      {
        title: { en: "Upload references you like", ko: "선호 레퍼런스 업로드" },
        description: { en: "Screenshots or files of brands you admire.", ko: "좋아하는 브랜드의 캡처나 파일." },
        type: "file",
      },
      {
        title: { en: "List your main competitors", ko: "주요 경쟁사 목록 작성" },
        description: { en: "Names or links are enough.", ko: "이름이나 링크면 충분합니다." },
        type: "text",
      },
    ],
    milestones: [
      {
        title: { en: "Brand direction", ko: "브랜드 방향성" },
        description: { en: "Moodboards and positioning.", ko: "무드보드와 포지셔닝입니다." },
      },
      {
        title: { en: "Logo concepts", ko: "로고 시안" },
        description: { en: "Two to three concepts to choose from.", ko: "선택할 수 있는 2~3개 시안입니다." },
      },
      {
        title: { en: "Brand guidelines", ko: "브랜드 가이드라인" },
        description: { en: "Final logo files and usage rules.", ko: "최종 로고 파일과 사용 규정입니다." },
      },
    ],
    invoices: standardInvoices,
  },
  {
    key: "consulting",
    name: { en: "Consulting engagement", ko: "컨설팅" },
    summary: {
      en: "Goals, background documents and stakeholders, then findings and final report sign-offs.",
      ko: "목표, 참고 문서, 담당자 정보를 받고 진단 결과와 최종 보고서를 승인받습니다.",
    },
    checklist: [
      {
        title: { en: "State your goals for this engagement", ko: "이번 컨설팅의 목표 작성" },
        description: {
          en: "What would make this a success three months from now?",
          ko: "3개월 뒤 어떤 결과가 나오면 성공이라고 보시나요?",
        },
        type: "text",
      },
      {
        title: { en: "Upload background documents", ko: "참고 문서 업로드" },
        description: { en: "Reports, org charts, past plans.", ko: "보고서, 조직도, 기존 계획서." },
        type: "file",
      },
      {
        title: { en: "List the people we should interview", ko: "인터뷰 대상자 목록 작성" },
        description: { en: "Name, role and email for each.", ko: "이름, 역할, 이메일을 적어 주세요." },
        type: "text",
      },
      {
        title: { en: "Confirm the kickoff meeting time", ko: "킥오프 미팅 일정 확인" },
        description: { en: "Mark as done once the invite is accepted.", ko: "초대를 수락하셨으면 완료로 표시해 주세요." },
        type: "confirm",
      },
    ],
    milestones: [
      {
        title: { en: "Discovery findings", ko: "진단 결과" },
        description: { en: "What we learned and where we will focus.", ko: "파악한 내용과 집중할 영역입니다." },
      },
      {
        title: { en: "Recommendations draft", ko: "제안서 초안" },
        description: { en: "Draft recommendations for your review.", ko: "검토용 제안 초안입니다." },
      },
      {
        title: { en: "Final report", ko: "최종 보고서" },
        description: { en: "The finished report and next steps.", ko: "완성된 보고서와 후속 조치입니다." },
      },
    ],
    invoices: standardInvoices,
  },
];

export function getTemplate(key: string): ProjectTemplate | undefined {
  return TEMPLATES.find((template) => template.key === key);
}

/**
 * Splits a budget across invoices by percentage. Rounding remainders go to the
 * last invoice so the parts always add up to the budget exactly.
 */
export function splitBudget(budgetMinor: number, percents: number[]): number[] {
  const parts = percents.map((percent) => Math.floor((budgetMinor * percent) / 100));
  const assigned = parts.reduce((sum, part) => sum + part, 0);
  if (parts.length > 0) parts[parts.length - 1] += budgetMinor - assigned;
  return parts;
}
