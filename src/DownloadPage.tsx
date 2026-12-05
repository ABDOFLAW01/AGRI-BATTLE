type DownloadPageProps = {
  language: 'ar' | 'en'
}

const releasesUrl = 'https://github.com/ABDOFLAW01/AGRI-BATTLE/releases'

const platforms = [
  { icon: '⊞', ar: 'Windows 64-bit', en: 'Windows x64', detailAr: 'مثبّت EXE لأجهزة Intel وAMD', detailEn: 'EXE installer for Intel and AMD PCs' },
  { icon: '⊞', ar: 'Windows ARM', en: 'Windows ARM64', detailAr: 'مثبّت EXE لأجهزة ARM64', detailEn: 'EXE installer for ARM64 devices' },
  { icon: '▣', ar: 'Android 64-bit', en: 'Android 64-bit', detailAr: 'ملف APK للتثبيت على أجهزة Android', detailEn: 'APK for Android devices' },
  { icon: '🐧', ar: 'Linux DEB', en: 'Linux DEB', detailAr: 'حزم x64 وARM64 لتوزيعات Debian وUbuntu', detailEn: 'x64 and ARM64 packages for Debian and Ubuntu' },
  { icon: '🐧', ar: 'Linux RPM', en: 'Linux RPM', detailAr: 'حزم x64 وARM64 لتوزيعات Fedora وRed Hat', detailEn: 'x64 and ARM64 packages for Fedora and Red Hat' },
  { icon: '🐧', ar: 'Linux AppImage', en: 'Linux AppImage', detailAr: 'x64 وARM64 دون تثبيت تقليدي', detailEn: 'x64 and ARM64; no traditional installation needed' },
]

export function DownloadPage({ language }: DownloadPageProps) {
  const ar = language === 'ar'

  return (
    <section className="app-page downloads-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'AGRI BATTLE على جهازك' : 'AGRI BATTLE ON YOUR DEVICE'}</span>
        <h1>{ar ? 'حمّل التطبيق الآن' : 'Download the app'}</h1>
        <p>{ar
          ? 'اختر نظام جهازك. ملفات التثبيت المنشورة تجدها في صفحة الإصدارات الرسمية.'
          : 'Choose your device. Published installers are available on the official releases page.'}</p>
        <a className="button button-primary" href={releasesUrl} target="_blank" rel="noreferrer">
          {ar ? 'عرض ملفات آخر إصدار' : 'View latest release files'} <span aria-hidden="true">↗</span>
        </a>
      </header>

      <div className="downloads-grid">
        {platforms.map((platform) => (
          <article className="page-card download-card" key={platform.en}>
            <span className="download-platform-icon" aria-hidden="true">{platform.icon}</span>
            <div>
              <h2>{ar ? platform.ar : platform.en}</h2>
              <p>{ar ? platform.detailAr : platform.detailEn}</p>
            </div>
            <a href={releasesUrl} target="_blank" rel="noreferrer">
              {ar ? 'افتح التنزيلات' : 'Open downloads'} <span aria-hidden="true">↗</span>
            </a>
          </article>
        ))}
      </div>

      <aside className="download-note">
        <strong>{ar ? 'ملاحظة' : 'Note'}</strong>
        <p>{ar
          ? 'قد لا تتوفر كل الحزم في كل إصدار. إذا لم تجد ملف نظامك في صفحة الإصدار، يمكنك تثبيت نسخة الويب كتطبيق PWA من قائمة المتصفح. تحتاج تطبيقات سطح المكتب وAndroid إلى اتصال بالإنترنت.'
          : 'Not every package is included in every release. If your installer is not listed, install the web app as a PWA from your browser menu. Desktop and Android apps require an internet connection.'}</p>
      </aside>
    </section>
  )
}
