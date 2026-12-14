import type { Locale } from '../types';

export const UI_STRINGS: Record<Locale, Record<string, string>> = {
  en: {
    navExams: 'Exams',
    navCatalog: 'Test Series',
    navCourses: 'Courses',
    navCurrentAffairs: 'Current Affairs',
    navAbout: 'About',
    navContact: 'Contact',
    signIn: 'Sign In',
    dashboard: 'Dashboard',
    adminPanel: 'Admin Panel',
    studentPortal: 'Student Portal',
    signOut: 'Sign Out',
    searchPlaceholder: 'Search SSC CGL, RRB NTPC, CTET, JPSC...',
    searchButton: 'Search Exams',
    allCategories: 'All Categories',
    exploreSyllabus: 'Explore Syllabus',
    subjectsLabel: 'Subjects',
    topicsLabel: 'Topics',
    examsLabel: 'Examinations',
    categoriesLabel: 'Exam Categories',
    facultyLabel: 'Core Faculty',
    studentsLabel: 'Registered Students',
    backToHome: 'Back to Home',
    backToExams: 'Back to All Exams',
    upcomingDate: 'Tentative Date',
    conductingBody: 'Conducting Body',
    examLevel: 'Level',
    syllabusBreakdown: 'Subject & Topic Syllabus',
    noSubjectsYet: 'Detailed subjects for this examination are being added by our Academic team.',
    tabTestSeries: 'Test Series',
    tabCourses: 'Courses',
    tabFreeMocks: 'Free Mock Tests',
    tabStudyNotes: 'Study Notes',
    contactTitle: 'Contact Academic Support',
    contactSubtitle: 'Have a question about exam syllabi, bilingual access, or upcoming batches? Send us a message.',
    sendMessage: 'Send Message',
    contactSuccess: 'Thank you. Your inquiry has been recorded and our team will respond shortly.',
    footerLegal: 'Legal & Policies',
    footerQuickLinks: 'Quick Links',
    footerContact: 'Contact',
    bilingualReady: 'Bilingual Portal',
    emailVerified: 'Email Verified',
    emailUnverified: 'Email Not Verified',
    verifyNow: 'Verify Email',
  },
  hi: {
    navExams: 'परीक्षाएं',
    navCatalog: 'टेस्ट सीरीज़',
    navCourses: 'कोर्स',
    navCurrentAffairs: 'समसामयिकी',
    navAbout: 'हमारे बारे में',
    navContact: 'संपर्क',
    signIn: 'लॉगिन करें',
    dashboard: 'डैशबोर्ड',
    adminPanel: 'एडमिन पैनल',
    studentPortal: 'छात्र पोर्टल',
    signOut: 'लॉगआउट',
    searchPlaceholder: 'परीक्षा खोजें (SSC CGL, RRB NTPC, CTET, JSSC, JPSC)...',
    searchButton: 'परीक्षा खोजें',
    allCategories: 'सभी श्रेणियां',
    exploreSyllabus: 'पाठ्यक्रम देखें',
    subjectsLabel: 'विषय',
    topicsLabel: 'टॉपिक',
    examsLabel: 'परीक्षाएं',
    categoriesLabel: 'परीक्षा श्रेणियां',
    facultyLabel: 'विशेषज्ञ शिक्षक',
    studentsLabel: 'पंजीकृत छात्र',
    backToHome: 'होम पर वापस जाएं',
    backToExams: 'सभी परीक्षाओं पर वापस जाएं',
    upcomingDate: 'संभावित तिथि',
    conductingBody: 'आयोजक संस्था',
    examLevel: 'स्तर',
    syllabusBreakdown: 'विषय और टॉपिक पाठ्यक्रम',
    noSubjectsYet: 'इस परीक्षा के विस्तृत विषय हमारी अकादमिक टीम द्वारा जोड़े जा रहे हैं।',
    tabTestSeries: 'टेस्ट सीरीज़',
    tabCourses: 'वीडियो कोर्स',
    tabFreeMocks: 'निःशुल्क मॉक टेस्ट',
    tabStudyNotes: 'स्टडी नोट्स',
    contactTitle: 'अकादमिक सहायता से संपर्क करें',
    contactSubtitle: 'परीक्षा पाठ्यक्रम, द्विभाषी माध्यम या आगामी बैच के बारे में कोई प्रश्न है? हमें संदेश भेजें।',
    sendMessage: 'संदेश भेजें',
    contactSuccess: 'धन्यवाद। आपका संदेश दर्ज कर लिया गया है और हमारी टीम शीघ्र संपर्क करेगी।',
    footerLegal: 'नीतियां एवं नियम',
    footerQuickLinks: 'त्वरित लिंक',
    footerContact: 'संपर्क विवरण',
    bilingualReady: 'द्विभाषी पोर्टल',
    emailVerified: 'ईमेल सत्यापित',
    emailUnverified: 'ईमेल असत्यापित',
    verifyNow: 'ईमेल सत्यापित करें',
  },
};

export function t(locale: Locale, key: string): string {
  return UI_STRINGS[locale]?.[key] ?? UI_STRINGS.en[key] ?? key;
}

export function pickLocale(locale: Locale, enValue?: string | null, hiValue?: string | null): string {
  if (locale === 'hi' && hiValue && hiValue.trim().length > 0) {
    return hiValue;
  }
  return enValue || hiValue || '';
}

export function formatExamDate(dateStr: string | null | undefined, locale: Locale): string {
  if (!dateStr) return locale === 'hi' ? 'शीघ्र घोषित' : 'To be announced';
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function paginateArray<T>(items: T[], page: number, pageSize: number) {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    page: safePage,
    totalPages,
    total: items.length,
  };
}
