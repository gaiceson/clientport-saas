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
  { label: { en: "Deposit", ko: "계약금", ja: "着手金", es: "Anticipo" }, kind: "deposit", percent: 30 },
  { label: { en: "Interim payment", ko: "중도금", ja: "中間金", es: "Pago intermedio" }, kind: "interim", percent: 40 },
  { label: { en: "Final payment", ko: "잔금", ja: "残金", es: "Pago final" }, kind: "final", percent: 30 },
];

export const TEMPLATES: ProjectTemplate[] = [
  {
    key: "web",
    name: { en: "Website build", ko: "웹 제작", ja: "Web サイト制作", es: "Sitio web" },
    summary: {
      en: "Brand assets, site content and access details, then design and launch sign-offs.",
      ko: "브랜드 자료, 사이트 콘텐츠, 접속 정보를 받고 디자인과 오픈 단계를 승인받습니다.",
      ja: "ブランド素材、サイトのコンテンツ、アクセス情報を受け取り、デザインと公開の各段階で承認を得ます。",
      es: "Recursos de marca, contenido del sitio y datos de acceso; después, aprobación del diseño y del lanzamiento.",
    },
    checklist: [
      {
        title: { en: "Upload your logo files", ko: "로고 파일 업로드", ja: "ロゴファイルをアップロード", es: "Sube los archivos de tu logotipo" },
        description: {
          en: "Vector formats (SVG, AI, EPS) work best.",
          ko: "벡터 형식(SVG, AI, EPS)이 가장 좋습니다.",
          ja: "ベクター形式（SVG、AI、EPS）が最適です。",
          es: "Los formatos vectoriales (SVG, AI, EPS) son los mejores.",
        },
        type: "file",
      },
      {
        title: {
          en: "Upload your business registration",
          ko: "사업자등록증 업로드",
          ja: "事業者登録書類をアップロード",
          es: "Sube tu documento de registro fiscal",
        },
        description: {
          en: "Needed for the contract and tax invoice.",
          ko: "계약서와 세금계산서 발행에 필요합니다.",
          ja: "契約書と請求書の発行に必要です。",
          es: "Lo necesitamos para el contrato y la factura.",
        },
        type: "file",
      },
      {
        title: {
          en: "Describe your business in a few sentences",
          ko: "사업 소개를 몇 문장으로 작성",
          ja: "事業内容を数文で説明",
          es: "Describe tu negocio en unas frases",
        },
        description: {
          en: "Who you serve, what you sell, and what makes you different.",
          ko: "주요 고객, 판매하는 것, 차별점을 적어 주세요.",
          ja: "主な顧客、提供しているもの、他社との違いをご記入ください。",
          es: "A quién te diriges, qué vendes y qué te diferencia.",
        },
        type: "text",
      },
      {
        title: {
          en: "Share domain and hosting access",
          ko: "도메인·호스팅 접속 정보 공유",
          ja: "ドメインとホスティングのアクセス情報を共有",
          es: "Comparte el acceso al dominio y al hosting",
        },
        description: {
          en: "Registrar name and how we should request access. Do not paste passwords here.",
          ko: "등록 업체명과 접근 권한 요청 방법을 적어 주세요. 비밀번호는 입력하지 마세요.",
          ja: "登録事業者名と、アクセス権の依頼方法をご記入ください。パスワードはここに入力しないでください。",
          es: "Nombre del registrador y cómo debemos solicitar el acceso. No pegues contraseñas aquí.",
        },
        type: "text",
      },
      {
        title: {
          en: "Confirm the sitemap we sent",
          ko: "전달드린 사이트맵 확인",
          ja: "お送りしたサイトマップを確認",
          es: "Confirma el mapa del sitio que te enviamos",
        },
        description: {
          en: "Mark as done once the page list looks right.",
          ko: "페이지 구성이 맞으면 완료로 표시해 주세요.",
          ja: "ページ構成に問題がなければ完了にしてください。",
          es: "Márcalo como hecho cuando la lista de páginas te parezca correcta.",
        },
        type: "confirm",
      },
    ],
    milestones: [
      {
        title: { en: "Wireframes", ko: "와이어프레임", ja: "ワイヤーフレーム", es: "Wireframes" },
        description: {
          en: "Page structure before visual design.",
          ko: "시각 디자인 전 페이지 구조입니다.",
          ja: "ビジュアルデザインの前段階となるページ構成です。",
          es: "La estructura de las páginas antes del diseño visual.",
        },
      },
      {
        title: { en: "Visual design", ko: "시각 디자인", ja: "ビジュアルデザイン", es: "Diseño visual" },
        description: {
          en: "Homepage and key page designs.",
          ko: "홈과 주요 페이지 디자인입니다.",
          ja: "トップページと主要ページのデザインです。",
          es: "Diseño de la página de inicio y de las páginas principales.",
        },
      },
      {
        title: { en: "Staging site", ko: "스테이징 사이트", ja: "ステージングサイト", es: "Sitio de pruebas" },
        description: {
          en: "The built site on a private URL.",
          ko: "비공개 주소에서 확인하는 완성 사이트입니다.",
          ja: "非公開 URL で確認できる、構築済みのサイトです。",
          es: "El sitio ya construido, en una URL privada.",
        },
      },
      {
        title: { en: "Launch", ko: "오픈", ja: "公開", es: "Lanzamiento" },
        description: {
          en: "Final approval before going live.",
          ko: "실서비스 전 최종 승인입니다.",
          ja: "本番公開前の最終承認です。",
          es: "Aprobación final antes de publicarlo.",
        },
      },
    ],
    invoices: standardInvoices,
  },
  {
    key: "branding",
    name: { en: "Brand identity", ko: "브랜딩", ja: "ブランドアイデンティティ", es: "Identidad de marca" },
    summary: {
      en: "A brand questionnaire and references, then direction, logo and guideline sign-offs.",
      ko: "브랜드 질문지와 레퍼런스를 받고 방향성, 로고, 가이드라인을 승인받습니다.",
      ja: "ブランドに関する質問票と参考資料を受け取り、方向性、ロゴ、ガイドラインの承認を得ます。",
      es: "Un cuestionario de marca y referencias; después, aprobación de la dirección, el logotipo y la guía de marca.",
    },
    checklist: [
      {
        title: { en: "Tell us about your brand", ko: "브랜드 소개 작성", ja: "ブランドについて教えてください", es: "Háblanos de tu marca" },
        description: {
          en: "Mission, audience, and three words you want people to associate with you.",
          ko: "미션, 타깃 고객, 그리고 떠올랐으면 하는 단어 세 가지를 적어 주세요.",
          ja: "ミッション、ターゲット、そしてブランドから連想してほしい言葉を 3 つご記入ください。",
          es: "Misión, público y tres palabras con las que quieres que te asocien.",
        },
        type: "text",
      },
      {
        title: {
          en: "Upload existing brand assets",
          ko: "기존 브랜드 자료 업로드",
          ja: "既存のブランド素材をアップロード",
          es: "Sube los recursos de marca que ya tienes",
        },
        description: {
          en: "Current logo, colors, fonts, past materials.",
          ko: "현재 로고, 컬러, 폰트, 기존 제작물.",
          ja: "現在のロゴ、カラー、フォント、過去の制作物。",
          es: "Logotipo actual, colores, tipografías y materiales anteriores.",
        },
        type: "file",
      },
      {
        title: {
          en: "Upload references you like",
          ko: "선호 레퍼런스 업로드",
          ja: "お好みの参考資料をアップロード",
          es: "Sube referencias que te gusten",
        },
        description: {
          en: "Screenshots or files of brands you admire.",
          ko: "좋아하는 브랜드의 캡처나 파일.",
          ja: "好きなブランドのスクリーンショットやファイル。",
          es: "Capturas o archivos de marcas que admiras.",
        },
        type: "file",
      },
      {
        title: {
          en: "List your main competitors",
          ko: "주요 경쟁사 목록 작성",
          ja: "主な競合他社を挙げてください",
          es: "Indica tus principales competidores",
        },
        description: {
          en: "Names or links are enough.",
          ko: "이름이나 링크면 충분합니다.",
          ja: "名称またはリンクだけで十分です。",
          es: "Basta con los nombres o los enlaces.",
        },
        type: "text",
      },
    ],
    milestones: [
      {
        title: { en: "Brand direction", ko: "브랜드 방향성", ja: "ブランドの方向性", es: "Dirección de marca" },
        description: {
          en: "Moodboards and positioning.",
          ko: "무드보드와 포지셔닝입니다.",
          ja: "ムードボードとポジショニングです。",
          es: "Moodboards y posicionamiento.",
        },
      },
      {
        title: { en: "Logo concepts", ko: "로고 시안", ja: "ロゴ案", es: "Propuestas de logotipo" },
        description: {
          en: "Two to three concepts to choose from.",
          ko: "선택할 수 있는 2~3개 시안입니다.",
          ja: "2〜3 案の中からお選びいただけます。",
          es: "Dos o tres propuestas entre las que elegir.",
        },
      },
      {
        title: { en: "Brand guidelines", ko: "브랜드 가이드라인", ja: "ブランドガイドライン", es: "Guía de marca" },
        description: {
          en: "Final logo files and usage rules.",
          ko: "최종 로고 파일과 사용 규정입니다.",
          ja: "最終版のロゴファイルと使用ルールです。",
          es: "Archivos finales del logotipo y normas de uso.",
        },
      },
    ],
    invoices: standardInvoices,
  },
  {
    key: "consulting",
    name: { en: "Consulting engagement", ko: "컨설팅", ja: "コンサルティング", es: "Consultoría" },
    summary: {
      en: "Goals, background documents and stakeholders, then findings and final report sign-offs.",
      ko: "목표, 참고 문서, 담당자 정보를 받고 진단 결과와 최종 보고서를 승인받습니다.",
      ja: "目標、参考資料、関係者の情報を受け取り、調査結果と最終報告書の承認を得ます。",
      es: "Objetivos, documentos de contexto y personas clave; después, aprobación de las conclusiones y del informe final.",
    },
    checklist: [
      {
        title: {
          en: "State your goals for this engagement",
          ko: "이번 컨설팅의 목표 작성",
          ja: "今回のコンサルティングの目標を記入",
          es: "Indica tus objetivos para este proyecto",
        },
        description: {
          en: "What would make this a success three months from now?",
          ko: "3개월 뒤 어떤 결과가 나오면 성공이라고 보시나요?",
          ja: "3 か月後にどのような結果が出ていれば成功といえますか？",
          es: "¿Qué tendría que pasar dentro de tres meses para considerarlo un éxito?",
        },
        type: "text",
      },
      {
        title: { en: "Upload background documents", ko: "참고 문서 업로드", ja: "参考資料をアップロード", es: "Sube documentos de contexto" },
        description: {
          en: "Reports, org charts, past plans.",
          ko: "보고서, 조직도, 기존 계획서.",
          ja: "報告書、組織図、過去の計画書。",
          es: "Informes, organigramas y planes anteriores.",
        },
        type: "file",
      },
      {
        title: {
          en: "List the people we should interview",
          ko: "인터뷰 대상자 목록 작성",
          ja: "インタビュー対象者を挙げてください",
          es: "Indica a quién debemos entrevistar",
        },
        description: {
          en: "Name, role and email for each.",
          ko: "이름, 역할, 이메일을 적어 주세요.",
          ja: "それぞれの氏名、役職、メールアドレスをご記入ください。",
          es: "Nombre, cargo y correo de cada persona.",
        },
        type: "text",
      },
      {
        title: {
          en: "Confirm the kickoff meeting time",
          ko: "킥오프 미팅 일정 확인",
          ja: "キックオフミーティングの日時を確認",
          es: "Confirma la hora de la reunión de inicio",
        },
        description: {
          en: "Mark as done once the invite is accepted.",
          ko: "초대를 수락하셨으면 완료로 표시해 주세요.",
          ja: "招待を承諾したら完了にしてください。",
          es: "Márcalo como hecho cuando hayas aceptado la invitación.",
        },
        type: "confirm",
      },
    ],
    milestones: [
      {
        title: { en: "Discovery findings", ko: "진단 결과", ja: "調査結果", es: "Conclusiones del diagnóstico" },
        description: {
          en: "What we learned and where we will focus.",
          ko: "파악한 내용과 집중할 영역입니다.",
          ja: "把握した内容と、重点的に取り組む領域です。",
          es: "Lo que hemos aprendido y dónde nos vamos a centrar.",
        },
      },
      {
        title: { en: "Recommendations draft", ko: "제안서 초안", ja: "提言のドラフト", es: "Borrador de recomendaciones" },
        description: {
          en: "Draft recommendations for your review.",
          ko: "검토용 제안 초안입니다.",
          ja: "ご確認いただくための提言案です。",
          es: "Borrador de recomendaciones para tu revisión.",
        },
      },
      {
        title: { en: "Final report", ko: "최종 보고서", ja: "最終報告書", es: "Informe final" },
        description: {
          en: "The finished report and next steps.",
          ko: "완성된 보고서와 후속 조치입니다.",
          ja: "完成した報告書と今後のステップです。",
          es: "El informe terminado y los siguientes pasos.",
        },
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
