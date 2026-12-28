import type { Locale } from "@/lib/i18n/dictionaries";
import { PLANS } from "@/lib/plans";
import { MAX_PROJECT_UPLOAD_BYTES, MAX_PROJECT_UPLOADS, MAX_UPLOAD_BYTES } from "@/lib/storage";
import { BUSINESS, legalLocale, PAYMENT_PROVIDER, type LegalLocale, type LegalSlug } from "./business";

export type LegalBlock = string | { list: string[] };
export type LegalSection = { heading: string; body: LegalBlock[] };
export type LegalDocument = { title: string; updated: string; intro: string; sections: LegalSection[] };

/** Date the three documents below were last changed. Update it with any edit to their text. */
export const LEGAL_UPDATED = { en: "December 29, 2026", ko: "2026년 12월 29일" } as const;

export type LegalContext = {
  /** Provider-hosted page where a subscriber manages or cancels the subscription, when configured. */
  billingPortalUrl: string | null;
};

const megabytes = (bytes: number) => bytes / (1024 * 1024);
const facts = {
  pro: PLANS.pro.priceMonthly,
  agency: PLANS.agency.priceMonthly,
  proPortals: PLANS.pro.portalLimit,
  freePortals: PLANS.free.portalLimit,
  fileMb: megabytes(MAX_UPLOAD_BYTES),
  projectFiles: MAX_PROJECT_UPLOADS,
  projectMb: megabytes(MAX_PROJECT_UPLOAD_BYTES),
  email: BUSINESS.email,
  provider: PAYMENT_PROVIDER,
};

function termsEn(): LegalDocument {
  const f = facts;
  return {
    title: "Terms of Service",
    updated: LEGAL_UPDATED.en,
    intro: `These terms govern your use of ClientPort (the "Service"), which is operated by ${BUSINESS.name.en} ("we", "us"). By creating an account or using the Service you agree to them. If you use the Service for a company, you confirm that you may accept these terms on its behalf.`,
    sections: [
      {
        heading: "1. The Service",
        body: [
          "ClientPort gives agencies a private portal for each client project. Through a portal link, the agency's client uploads onboarding files, answers questions, approves milestones or asks for revisions, and sees the invoice schedule. The agency manages everything from a dashboard.",
          "The Service is intended for business use. We may add, change or remove features as the product develops.",
        ],
      },
      {
        heading: "2. Accounts",
        body: [
          "You must give accurate information when you sign up, keep your password confidential, and be legally able to enter into a contract. You are responsible for what happens under your account.",
          `There is currently no email verification and no self-service password reset. If you lose access to your account, contact us at ${f.email}.`,
        ],
      },
      {
        heading: "3. Portal links",
        body: [
          "Each portal link opens its portal without a login. Anyone who has the link can view that project's portal, upload files and respond on the client's behalf, so treat a link as confidential and send it only to the people who should have it.",
          "You can reissue, expire or revoke a link from the dashboard at any time. The previous link stops working immediately.",
        ],
      },
      {
        heading: "4. Plans, prices and payment",
        body: [
          {
            list: [
              `Free: ${f.freePortals} active portal, at no charge.`,
              `Pro: US$${f.pro} per month, up to ${f.proPortals} active portals.`,
              `Agency: US$${f.agency} per month, unlimited active portals and your own logo and brand color on the portal.`,
            ],
          },
          "Paid plans are monthly subscriptions. They are charged in advance and renew automatically each month until you cancel.",
          `Payments are processed by ${f.provider}, which acts as our Merchant of Record: ${f.provider} is the seller of the subscription, takes the payment, adds any taxes that apply where you are, and sends your receipt. ${f.provider}'s own terms apply to the payment itself. We do not receive or store your card details.`,
          "Prices do not include taxes unless stated. If we change a price, we will tell you by email or in the Service beforehand, and the new price applies from your next billing period.",
          "When a paid subscription ends, your account returns to the Free plan. Portals you already have keep working; you cannot activate new ones until you are within the Free plan's limit.",
        ],
      },
      {
        heading: "5. Cancellation and refunds",
        body: ["You can cancel a paid subscription at any time. Cancellation and refunds are described in the Refund Policy, which is part of these terms."],
      },
      {
        heading: "6. Your content and your clients' data",
        body: [
          "You and your clients keep all rights to the files, text and other content put into the Service. You give us permission to store, process and display that content only as needed to run the Service for you.",
          "You are responsible for the content you and your clients add, and for having the right to collect and use your clients' information. For personal data about your clients, you are the controller and we process it on your behalf, as described in the Privacy Policy.",
        ],
      },
      {
        heading: "7. Acceptable use",
        body: [
          "You agree not to:",
          {
            list: [
              "use the Service for anything unlawful, or upload content that is illegal, infringing or malicious;",
              "try to access another customer's data, or probe, overload or disrupt the Service;",
              "get around plan limits, or resell the Service without our written consent.",
            ],
          },
          `Uploads are limited to ${f.fileMb} MB per file, and to ${f.projectFiles} files or ${f.projectMb} MB per project.`,
        ],
      },
      {
        heading: "8. Availability and suspension",
        body: [
          "We work to keep the Service available but do not promise that it will be uninterrupted or error-free. It may be unavailable during maintenance or because of events outside our control.",
          "We may suspend or close an account that breaks these terms or puts the Service or other customers at risk. Where we reasonably can, we will tell you first.",
        ],
      },
      {
        heading: "9. Ending your use",
        body: [
          `You may stop using the Service at any time. To have your account and its data deleted, email ${f.email} from the address on the account. When an account is closed, its portal links stop working.`,
        ],
      },
      {
        heading: "10. Disclaimers and liability",
        body: [
          'To the extent the law allows, the Service is provided "as is", without warranties of any kind.',
          "To the extent the law allows, we are not liable for indirect or consequential loss, or for lost profits, revenue or data, and our total liability for any claim relating to the Service is limited to the amount you paid for it in the 12 months before the claim arose.",
          "Nothing in these terms limits liability that cannot be limited by law, or any rights you have by law that cannot be waived.",
        ],
      },
      {
        heading: "11. Changes to these terms",
        body: [
          "We may update these terms. The current version is always on this page with the date it was last updated. If a change is material, we will tell you by email or in the Service before it takes effect. Continuing to use the Service after that means you accept the updated terms.",
        ],
      },
      {
        heading: "12. Governing law",
        body: [
          "These terms are governed by the laws of the Republic of Korea. Disputes are subject to the court that has jurisdiction under the Korean Civil Procedure Act.",
        ],
      },
      { heading: "13. Contact", body: [`Questions about these terms: ${f.email}.`] },
    ],
  };
}

function termsKo(): LegalDocument {
  const f = facts;
  return {
    title: "이용약관",
    updated: LEGAL_UPDATED.ko,
    intro: `본 약관은 ${BUSINESS.name.ko}(이하 "회사")가 운영하는 ClientPort(이하 "서비스")의 이용 조건을 정합니다. 계정을 만들거나 서비스를 이용하면 본 약관에 동의한 것으로 봅니다. 회사나 단체를 대신해 이용하는 경우, 그 회사나 단체를 대신해 본 약관에 동의할 권한이 있음을 확인합니다.`,
    sections: [
      {
        heading: "제1조 (서비스)",
        body: [
          "ClientPort는 에이전시가 고객 프로젝트마다 전용 포털을 만들 수 있게 해 주는 서비스입니다. 에이전시의 고객은 포털 링크를 통해 온보딩 자료를 올리고, 질문에 답하고, 마일스톤을 승인하거나 수정을 요청하고, 청구 일정을 확인합니다. 에이전시는 대시보드에서 이를 관리합니다.",
          "서비스는 사업 목적의 이용을 전제로 합니다. 회사는 제품 개선에 따라 기능을 추가, 변경 또는 중단할 수 있습니다.",
        ],
      },
      {
        heading: "제2조 (계정)",
        body: [
          "가입 시 정확한 정보를 입력해야 하고, 비밀번호를 안전하게 관리해야 하며, 계약을 체결할 법적 능력이 있어야 합니다. 계정에서 이루어진 활동에 대한 책임은 이용자에게 있습니다.",
          `현재 이메일 인증과 비밀번호 재설정 기능은 제공되지 않습니다. 계정에 접근할 수 없게 된 경우 ${f.email}로 문의해 주세요.`,
        ],
      },
      {
        heading: "제3조 (포털 링크)",
        body: [
          "포털 링크는 로그인 없이 해당 포털을 엽니다. 링크를 가진 사람은 누구나 그 프로젝트의 포털을 보고, 파일을 올리고, 고객을 대신해 응답할 수 있으므로, 링크를 기밀로 취급하고 필요한 사람에게만 전달해야 합니다.",
          "이용자는 대시보드에서 언제든지 링크를 재발급하거나 만료 또는 폐기할 수 있으며, 이전 링크는 즉시 사용할 수 없게 됩니다.",
        ],
      },
      {
        heading: "제4조 (요금제, 가격 및 결제)",
        body: [
          {
            list: [
              `Free: 활성 포털 ${f.freePortals}개, 무료`,
              `Pro: 월 US$${f.pro}, 활성 포털 최대 ${f.proPortals}개`,
              `Agency: 월 US$${f.agency}, 활성 포털 무제한 및 포털에 자사 로고와 브랜드 색상 적용`,
            ],
          },
          "유료 요금제는 월 단위 구독입니다. 요금은 선불로 청구되며, 해지하기 전까지 매월 자동으로 갱신됩니다.",
          `결제는 회사의 공식 판매 대행사(Merchant of Record)인 ${f.provider}가 처리합니다. ${f.provider}가 구독의 판매자로서 대금을 받고, 이용자의 지역에 적용되는 세금을 더하며, 영수증을 발송합니다. 결제 자체에는 ${f.provider}의 약관이 적용됩니다. 회사는 카드 정보를 받거나 저장하지 않습니다.`,
          "별도 표시가 없는 한 가격에는 세금이 포함되어 있지 않습니다. 가격을 변경하는 경우 이메일 또는 서비스 내 안내로 미리 알리며, 변경된 가격은 다음 결제 주기부터 적용됩니다.",
          "유료 구독이 종료되면 계정은 Free 요금제로 돌아갑니다. 기존 포털은 계속 작동하지만, Free 요금제 한도 이내가 될 때까지 새 포털을 활성화할 수 없습니다.",
        ],
      },
      {
        heading: "제5조 (해지 및 환불)",
        body: ["유료 구독은 언제든지 해지할 수 있습니다. 해지와 환불에 관한 사항은 본 약관의 일부인 환불 정책에서 정합니다."],
      },
      {
        heading: "제6조 (이용자 콘텐츠와 고객 데이터)",
        body: [
          "서비스에 등록된 파일, 글 및 기타 콘텐츠에 대한 권리는 이용자와 이용자의 고객에게 있습니다. 이용자는 회사가 서비스 제공에 필요한 범위에서만 해당 콘텐츠를 저장, 처리, 표시하는 것을 허락합니다.",
          "이용자와 이용자의 고객이 등록한 콘텐츠, 그리고 고객 정보를 수집하고 이용할 권한을 갖추는 일은 이용자의 책임입니다. 이용자의 고객에 관한 개인정보에 대해서는 이용자가 개인정보처리자이고, 회사는 개인정보처리방침에 따라 이용자를 대신해 이를 처리합니다.",
        ],
      },
      {
        heading: "제7조 (금지 행위)",
        body: [
          "이용자는 다음 행위를 해서는 안 됩니다.",
          {
            list: [
              "서비스를 불법적인 목적으로 이용하거나 불법, 권리 침해 또는 악성 콘텐츠를 올리는 행위",
              "다른 이용자의 데이터에 접근하려 하거나 서비스를 탐색, 과부하 또는 방해하는 행위",
              "요금제 한도를 우회하거나 회사의 서면 동의 없이 서비스를 재판매하는 행위",
            ],
          },
          `업로드는 파일당 ${f.fileMb}MB, 프로젝트당 파일 ${f.projectFiles}개 또는 총 ${f.projectMb}MB로 제한됩니다.`,
        ],
      },
      {
        heading: "제8조 (서비스 제공과 이용 제한)",
        body: [
          "회사는 서비스를 안정적으로 제공하기 위해 노력하지만, 중단이나 오류가 없음을 보증하지는 않습니다. 점검 또는 회사가 통제할 수 없는 사유로 서비스를 이용하지 못할 수 있습니다.",
          "본 약관을 위반하거나 서비스 또는 다른 이용자에게 위험을 주는 계정은 이용을 제한하거나 해지할 수 있습니다. 합리적으로 가능한 경우 사전에 알립니다.",
        ],
      },
      {
        heading: "제9조 (이용 종료)",
        body: [
          `이용자는 언제든지 서비스 이용을 중단할 수 있습니다. 계정과 데이터의 삭제를 원하면 계정에 등록된 이메일 주소로 ${f.email}에 요청해 주세요. 계정이 해지되면 해당 계정의 포털 링크는 작동하지 않습니다.`,
        ],
      },
      {
        heading: "제10조 (보증의 부인과 책임의 제한)",
        body: [
          "법이 허용하는 범위에서 서비스는 어떠한 보증도 없이 \"있는 그대로\" 제공됩니다.",
          "법이 허용하는 범위에서 회사는 간접 손해, 결과적 손해, 이익·매출·데이터의 손실에 대해 책임지지 않으며, 서비스와 관련된 청구에 대한 회사의 총 책임은 청구 원인이 발생하기 전 12개월 동안 이용자가 지급한 금액을 한도로 합니다.",
          "본 약관은 법률상 제한할 수 없는 책임이나 포기할 수 없는 이용자의 권리를 제한하지 않습니다.",
        ],
      },
      {
        heading: "제11조 (약관의 변경)",
        body: [
          "회사는 본 약관을 변경할 수 있습니다. 현재 적용되는 약관과 최종 수정일은 항상 이 페이지에 게시됩니다. 중요한 변경은 시행 전에 이메일 또는 서비스 내 안내로 알립니다. 그 이후에도 서비스를 계속 이용하면 변경된 약관에 동의한 것으로 봅니다.",
        ],
      },
      {
        heading: "제12조 (준거법 및 관할)",
        body: ["본 약관은 대한민국 법률에 따릅니다. 분쟁에 관한 소송은 민사소송법에 따른 관할 법원에 제기합니다."],
      },
      { heading: "제13조 (문의)", body: [`본 약관에 관한 문의: ${f.email}`] },
    ],
  };
}

function privacyEn(): LegalDocument {
  const f = facts;
  return {
    title: "Privacy Policy",
    updated: LEGAL_UPDATED.en,
    intro: `This policy explains what personal data ${BUSINESS.name.en} ("we") handles when you use ClientPort, why, and what choices you have. ${BUSINESS.representative.en} is responsible for privacy matters and can be reached at ${f.email}.`,
    sections: [
      {
        heading: "1. Data we handle",
        body: [
          {
            list: [
              "Account data: your agency's name, your name, your work email address, and your password. The password is stored only as a salted hash; we cannot read it.",
              "If you sign in with Google, Microsoft, GitHub or Kakao: the account identifier, email address and display name that the provider shares with us. We never receive your password for that provider, and we do not keep the provider's access token after sign-in.",
              "What you add: client company names and contact emails, projects, checklists, milestones, deliverable links, invoice schedules, and your logo link and brand color.",
              "What your clients add through a portal: uploaded files, written answers, approvals and revision comments.",
              `Subscription data: your plan, and the customer and subscription identifiers ${f.provider} gives us. Card details are entered on ${f.provider}'s checkout and never reach us.`,
              "Technical data: a login session cookie and a language cookie (see section 5), and your IP address, which is used for short-lived counters that limit repeated login and signup attempts.",
            ],
          },
          "We do not use analytics or advertising trackers, and we do not sell personal data.",
        ],
      },
      {
        heading: "2. Why we use it",
        body: [
          {
            list: [
              "to provide the Service: sign you in, show your projects and portals, and store what you and your clients add;",
              "to apply your plan and its limits, based on the subscription status the payment provider reports;",
              "to keep the Service secure and prevent abuse;",
              "to answer your requests and to meet legal obligations.",
            ],
          },
        ],
      },
      {
        heading: "3. Your clients' data",
        body: [
          "When an agency uses ClientPort for a client project, the agency decides what is collected and why. For that data the agency is the controller and we act on its instructions as a processor. If you are an agency's client and have a question or request about your data, contact that agency first; we will help the agency respond.",
        ],
      },
      {
        heading: "4. Who we share it with",
        body: [
          "We share personal data only with the service providers that help us run the Service, and only as far as they need it:",
          {
            list: [
              `${f.provider} (payments, as Merchant of Record): the details you enter at checkout, and a reference to your account so the payment can be matched to it.`,
              "Hostinger (hosting): the servers where the application, its database and uploaded files are stored.",
              "Cloudflare (network delivery and security): requests to the Service pass through its network.",
            ],
          },
          "These providers may process data in countries other than yours, including outside the Republic of Korea. They and we may keep technical logs, such as IP addresses and request times, for security and operations. We disclose personal data to authorities only when the law requires it.",
        ],
      },
      {
        heading: "5. Cookies",
        body: [
          {
            list: [
              "cp_session: keeps you signed in. Set when you log in, readable only by the server, and valid for up to 30 days.",
              "cp_oauth_state: set only while you sign in with Google, Microsoft, GitHub or Kakao, to confirm that the reply comes from the browser that started the sign-in. Removed when the sign-in finishes, or after 10 minutes.",
              "lang: remembers the language you chose. Kept for one year. The same choice is also saved in your browser's local storage under the same name, so it can be restored if the cookie is cleared.",
            ],
          },
          "We set no advertising or analytics cookies. Client portals need no login cookie; access is through the portal link.",
        ],
      },
      {
        heading: "6. How long we keep it",
        body: [
          {
            list: [
              "Account and project data: for as long as your account exists. After a deletion request we delete it without undue delay.",
              "Uploaded files: until the agency removes the checklist item or the account is deleted. A checklist item keeps its 3 most recent files; older ones are deleted when a new file is uploaded.",
              "Login sessions: up to 30 days. Rate-limit counters: they expire within an hour and are removed when the counters are next cleaned up.",
              "Records the law requires us to keep, such as records of transactions, are kept for the period the law sets.",
            ],
          },
        ],
      },
      {
        heading: "7. Security",
        body: [
          "Passwords and session tokens are stored only as hashes, connections are encrypted with HTTPS, each portal link carries a long random token, and every request is limited to the account or project it belongs to. No system is perfectly secure, so we cannot guarantee absolute security.",
        ],
      },
      {
        heading: "8. Your rights",
        body: [
          `You can ask us for a copy of your personal data, to correct it, to delete it, or to stop or restrict how we use it. Email ${f.email} from the address on your account and we will respond within the time the law requires. You also have the right to complain to the data protection authority where you live; in Korea, that is the Personal Information Protection Commission.`,
        ],
      },
      {
        heading: "9. Children",
        body: ["The Service is for businesses and is not directed at children under 14. We do not knowingly collect their personal data."],
      },
      {
        heading: "10. Changes and contact",
        body: [
          `We may update this policy; the current version and the date it was last updated are always on this page, and we will tell you about material changes by email or in the Service. Questions: ${f.email}.`,
        ],
      },
    ],
  };
}

function privacyKo(): LegalDocument {
  const f = facts;
  return {
    title: "개인정보처리방침",
    updated: LEGAL_UPDATED.ko,
    intro: `${BUSINESS.name.ko}(이하 "회사")는 ClientPort를 운영하면서 처리하는 개인정보의 항목, 목적, 이용자의 권리를 본 방침에서 안내합니다. 개인정보 보호책임자는 ${BUSINESS.representative.ko}(대표)이며, ${f.email}로 연락할 수 있습니다.`,
    sections: [
      {
        heading: "1. 처리하는 개인정보 항목",
        body: [
          {
            list: [
              "계정 정보: 에이전시 이름, 이름, 업무용 이메일 주소, 비밀번호. 비밀번호는 솔트를 적용한 해시로만 저장되며 회사는 이를 알 수 없습니다.",
              "Google, Microsoft, GitHub 또는 카카오로 로그인하는 경우: 해당 서비스가 회사에 제공하는 계정 식별자, 이메일 주소, 표시 이름. 회사는 해당 서비스의 비밀번호를 전달받지 않으며, 로그인 이후 해당 서비스의 접근 토큰을 보관하지 않습니다.",
              "이용자가 등록하는 정보: 고객사 이름과 담당자 이메일, 프로젝트, 체크리스트, 마일스톤, 산출물 링크, 청구 일정, 로고 링크와 브랜드 색상",
              "이용자의 고객이 포털에서 등록하는 정보: 업로드한 파일, 작성한 답변, 승인 및 수정 요청 내용",
              `구독 정보: 요금제, ${f.provider}가 회사에 전달하는 고객 식별자와 구독 식별자. 카드 정보는 ${f.provider}의 결제 화면에서 입력되며 회사에 전달되지 않습니다.`,
              "기술 정보: 로그인 세션 쿠키와 언어 쿠키(제5항 참고), 그리고 로그인·가입 반복 시도를 제한하는 단기 카운터에 사용되는 IP 주소",
            ],
          },
          "회사는 분석 또는 광고 목적의 추적 도구를 사용하지 않으며, 개인정보를 판매하지 않습니다.",
        ],
      },
      {
        heading: "2. 처리 목적",
        body: [
          {
            list: [
              "서비스 제공: 로그인, 프로젝트와 포털 표시, 이용자와 고객이 등록한 정보의 저장",
              "결제 서비스가 알려 주는 구독 상태에 따른 요금제와 한도 적용",
              "서비스 보안 유지와 부정 이용 방지",
              "문의 응대 및 법령상 의무 이행",
            ],
          },
        ],
      },
      {
        heading: "3. 이용자의 고객에 관한 정보",
        body: [
          "에이전시가 고객 프로젝트에 ClientPort를 사용하는 경우, 어떤 정보를 왜 수집할지는 에이전시가 정합니다. 이 정보에 대해서는 에이전시가 개인정보처리자이고, 회사는 에이전시의 지시에 따라 처리하는 수탁자입니다. 에이전시의 고객으로서 본인 정보에 관한 문의나 요청이 있으면 먼저 해당 에이전시에 연락해 주세요. 회사는 에이전시가 응답할 수 있도록 협조합니다.",
        ],
      },
      {
        heading: "4. 처리 위탁 및 국외 이전",
        body: [
          "회사는 서비스 운영에 필요한 다음 업체에 한하여, 필요한 범위에서만 개인정보 처리를 맡깁니다.",
          {
            list: [
              `${f.provider}(결제, 공식 판매 대행사): 결제 화면에서 입력한 정보와, 결제를 계정에 연결하기 위한 계정 참조 값`,
              "Hostinger(호스팅): 애플리케이션, 데이터베이스, 업로드 파일이 저장되는 서버",
              "Cloudflare(네트워크 전송 및 보안): 서비스로 들어오는 요청이 이 업체의 네트워크를 거칩니다.",
            ],
          },
          "위 업체들은 대한민국 밖을 포함해 이용자가 있는 국가 이외의 국가에서 정보를 처리할 수 있습니다. 회사와 위 업체들은 보안과 운영을 위해 IP 주소, 요청 시각 등 기술 로그를 보관할 수 있습니다. 법령에 따라 요구되는 경우에만 관계 기관에 개인정보를 제공합니다.",
        ],
      },
      {
        heading: "5. 쿠키",
        body: [
          {
            list: [
              "cp_session: 로그인 상태를 유지합니다. 로그인 시 설정되며 서버만 읽을 수 있고 최대 30일간 유효합니다.",
              "cp_oauth_state: Google, Microsoft, GitHub 또는 카카오로 로그인하는 동안에만 설정되며, 로그인을 시작한 브라우저로 응답이 돌아왔는지 확인하는 데 사용됩니다. 로그인이 끝나면 삭제되고, 그렇지 않으면 10분 후 만료됩니다.",
              "lang: 선택한 언어를 기억합니다. 1년간 보관됩니다. 쿠키가 지워져도 복원할 수 있도록 같은 값이 브라우저의 로컬 스토리지에도 같은 이름으로 저장됩니다.",
            ],
          },
          "광고 또는 분석 쿠키는 설정하지 않습니다. 고객 포털은 로그인 쿠키를 사용하지 않으며 포털 링크로 접근합니다.",
        ],
      },
      {
        heading: "6. 보유 기간 및 파기",
        body: [
          {
            list: [
              "계정 및 프로젝트 정보: 계정이 유지되는 동안 보관하며, 삭제 요청을 받으면 지체 없이 파기합니다.",
              "업로드 파일: 에이전시가 체크리스트 항목을 삭제하거나 계정이 삭제될 때까지 보관합니다. 체크리스트 항목마다 최근 파일 3개만 보관하며, 새 파일이 올라오면 가장 오래된 파일은 삭제됩니다.",
              "로그인 세션: 최대 30일. 시도 제한 카운터: 1시간 이내에 만료되며 다음 정리 시점에 삭제됩니다.",
              "거래 기록 등 법령에 따라 보관해야 하는 기록은 법령이 정한 기간 동안 보관합니다.",
            ],
          },
        ],
      },
      {
        heading: "7. 안전성 확보 조치",
        body: [
          "비밀번호와 세션 토큰은 해시로만 저장하고, 통신은 HTTPS로 암호화하며, 포털 링크에는 길고 무작위인 토큰을 사용하고, 모든 요청은 해당 계정 또는 프로젝트 범위로 제한합니다. 다만 어떤 시스템도 완벽하게 안전할 수는 없으므로 절대적인 보안을 보장하지는 않습니다.",
        ],
      },
      {
        heading: "8. 정보주체의 권리",
        body: [
          `이용자는 본인 개인정보의 열람, 정정, 삭제, 처리 정지를 요청할 수 있습니다. 계정에 등록된 이메일 주소로 ${f.email}에 요청하면 법령이 정한 기간 안에 답변합니다. 또한 개인정보보호위원회 등 관할 감독기관에 민원을 제기할 수 있습니다.`,
        ],
      },
      {
        heading: "9. 아동의 개인정보",
        body: ["서비스는 사업자를 대상으로 하며 만 14세 미만 아동을 대상으로 하지 않습니다. 회사는 아동의 개인정보를 알면서 수집하지 않습니다."],
      },
      {
        heading: "10. 방침의 변경 및 문의",
        body: [
          `본 방침은 변경될 수 있습니다. 현재 적용되는 방침과 최종 수정일은 항상 이 페이지에 게시되며, 중요한 변경은 이메일 또는 서비스 내 안내로 알립니다. 문의: ${f.email}`,
        ],
      },
    ],
  };
}

function refundEn({ billingPortalUrl }: LegalContext): LegalDocument {
  const f = facts;
  const where = billingPortalUrl
    ? `the customer portal (${billingPortalUrl}), which is also linked from "Manage or cancel subscription" on the Plan and billing page of your dashboard`
    : `the customer portal linked from "Manage or cancel subscription" on the Plan and billing page of your dashboard, or from the receipt email ${f.provider} sent you`;
  return {
    title: "Refund Policy",
    updated: LEGAL_UPDATED.en,
    intro: `This policy covers paid ClientPort subscriptions, sold through ${f.provider} as our Merchant of Record on behalf of ${BUSINESS.name.en}.`,
    sections: [
      {
        heading: "1. What you are buying",
        body: [
          "ClientPort is software delivered online as a subscription. There is nothing to ship: the paid plan is applied to your account as soon as the payment is confirmed, and you can use it straight away.",
        ],
      },
      {
        heading: "2. Billing date and cycle",
        body: [
          `Pro costs US$${f.pro} per month and Agency US$${f.agency} per month, plus any taxes that apply where you are.`,
          "Subscriptions are billed monthly, in advance. The first charge is made on the day you subscribe. That day of the month becomes your billing date, and the subscription renews automatically on it every month until you cancel.",
          `${f.provider} takes the payment and emails you a receipt for every charge.`,
        ],
      },
      {
        heading: "3. Cancelling",
        body: [
          `You can cancel at any time, with no cancellation fee, in ${where}.`,
          "Once you cancel, you are not charged on your next billing date or afterwards. Your paid plan normally stays active until the end of the period you have already paid for; when the payment provider reports that the subscription has ended, your account returns to the Free plan.",
          "Cancelling does not delete your account or data. Your existing portals keep working, and the Free plan's limit applies to activating new ones.",
        ],
      },
      {
        heading: "4. When we refund",
        body: [
          "We refund a charge in these cases:",
          {
            list: [
              "Billing errors: you were charged twice, charged the wrong amount, or charged after a cancellation had taken effect.",
              "Service not provided for technical reasons on our side: for example, the paid plan was not applied to your account after payment, or the Service could not be used for a substantial part of the period.",
            ],
          },
          `Email ${f.email} within 7 days of the charge, from the address on your account, with the date and amount of the charge or your receipt number, and a short description of what happened.`,
          `We review each request and reply by email. Approved refunds are issued through ${f.provider} to the original payment method; how quickly the money appears depends on your card issuer or bank.`,
        ],
      },
      {
        heading: "5. What is not refunded",
        body: [
          "Outside the cases above, charges already made are not refunded: there are no partial refunds for the unused part of a billing period after you cancel, or for portals or features you did not use.",
          "This policy does not limit any right to a refund or to withdraw from a purchase that the law gives you and that cannot be waived.",
        ],
      },
      { heading: "6. Contact", body: [`Refund requests and questions: ${f.email}.`] },
    ],
  };
}

function refundKo({ billingPortalUrl }: LegalContext): LegalDocument {
  const f = facts;
  const where = billingPortalUrl
    ? `고객 포털(${billingPortalUrl})에서 해지할 수 있습니다. 대시보드의 "플랜 및 결제" 페이지에 있는 "구독 관리 또는 취소" 버튼으로도 같은 포털이 열립니다.`
    : `대시보드의 "플랜 및 결제" 페이지에 있는 "구독 관리 또는 취소" 버튼, 또는 ${f.provider}가 보낸 영수증 이메일의 링크로 열리는 고객 포털에서 해지할 수 있습니다.`;
  return {
    title: "환불 정책",
    updated: LEGAL_UPDATED.ko,
    intro: `본 정책은 ${BUSINESS.name.ko}를 대신해 공식 판매 대행사(Merchant of Record)인 ${f.provider}를 통해 판매되는 ClientPort 유료 구독에 적용됩니다.`,
    sections: [
      {
        heading: "1. 구매 대상",
        body: [
          "ClientPort는 온라인으로 제공되는 구독형 소프트웨어(SaaS)입니다. 배송되는 상품이 없으며, 결제가 확인되는 즉시 유료 요금제가 계정에 적용되어 바로 이용할 수 있습니다.",
        ],
      },
      {
        heading: "2. 결제일과 청구 주기",
        body: [
          `Pro는 월 US$${f.pro}, Agency는 월 US$${f.agency}이며, 이용자의 지역에 적용되는 세금이 더해질 수 있습니다.`,
          "구독 요금은 매월 선불로 청구됩니다. 첫 결제는 구독을 시작한 날에 이루어지고, 그 날짜가 매월 결제일이 되며, 해지하기 전까지 매월 결제일에 자동으로 갱신됩니다.",
          `결제는 ${f.provider}가 처리하며, 결제할 때마다 영수증을 이메일로 보냅니다.`,
        ],
      },
      {
        heading: "3. 해지",
        body: [
          `구독은 언제든지 해지 수수료 없이 해지할 수 있습니다. ${where}`,
          "해지하면 다음 결제일부터 요금이 청구되지 않습니다. 유료 요금제는 통상 이미 결제한 기간이 끝날 때까지 유지되며, 결제 서비스가 구독 종료를 알리면 계정은 Free 요금제로 돌아갑니다.",
          "해지해도 계정과 데이터는 삭제되지 않습니다. 기존 포털은 계속 작동하며, 새 포털 활성화에는 Free 요금제 한도가 적용됩니다.",
        ],
      },
      {
        heading: "4. 환불 기준",
        body: [
          "다음의 경우 결제 금액을 환불합니다.",
          {
            list: [
              "오과금: 이중으로 결제되었거나, 금액이 잘못 청구되었거나, 해지가 적용된 이후에 청구된 경우",
              "회사 측 기술적 사유로 서비스가 제공되지 않은 경우: 예를 들어 결제 후 유료 요금제가 계정에 적용되지 않았거나, 결제 기간의 상당 부분 동안 서비스를 이용할 수 없었던 경우",
            ],
          },
          `결제일로부터 7일 이내에, 계정에 등록된 이메일 주소로 ${f.email}에 결제 일자와 금액(또는 영수증 번호), 그리고 발생한 상황을 간단히 적어 문의해 주세요.`,
          `회사는 요청을 검토한 뒤 이메일로 답변합니다. 승인된 환불은 ${f.provider}를 통해 원래의 결제 수단으로 처리되며, 실제 입금 시점은 카드사 또는 은행에 따라 다릅니다.`,
        ],
      },
      {
        heading: "5. 환불되지 않는 경우",
        body: [
          "위 기준에 해당하지 않는 경우 이미 결제된 요금은 환불되지 않습니다. 해지 후 남은 기간에 대한 일할 환불이나, 사용하지 않은 포털 또는 기능에 대한 환불은 제공되지 않습니다.",
          "본 정책은 법령이 보장하며 포기할 수 없는 청약철회권 또는 환불받을 권리를 제한하지 않습니다.",
        ],
      },
      { heading: "6. 문의", body: [`환불 요청 및 문의: ${f.email}`] },
    ],
  };
}

const BUILDERS: Record<LegalSlug, Record<LegalLocale, (context: LegalContext) => LegalDocument>> = {
  terms: { en: termsEn, ko: termsKo },
  privacy: { en: privacyEn, ko: privacyKo },
  refund: { en: refundEn, ko: refundKo },
};

/** The document in Korean for Korean readers and in the English original for everyone else. */
export function legalDocument(slug: LegalSlug, locale: Locale, context: LegalContext = { billingPortalUrl: null }): LegalDocument {
  return BUILDERS[slug][legalLocale(locale)](context);
}
