type DownloadPageProps = {
  language: 'ar' | 'en'
}

const releasesUrl = 'https://github.com/ABDOFLAW01/AGRI-BATTLE/releases'
const directDownloadUrl = (file: string) => `${releasesUrl}/latest/download/${file}`

const platforms = [
  {
    icon: '⊞',
    ar: 'Windows 64-bit',
    en: 'Windows x64',
    detailAr: 'مثبّت EXE لأجهزة Intel وAMD',
    detailEn: 'EXE installer for Intel and AMD PCs',
    downloads: [{ labelAr: 'تنزيل x64', labelEn: 'Download x64', file: 'AGRI-BATTLE-windows-x64.exe' }],
  },
  {
    icon: '⊞',
    ar: 'Windows ARM',
    en: 'Windows ARM64',
    detailAr: 'مثبّت EXE لأجهزة ARM64',
    detailEn: 'EXE installer for ARM64 devices',
    downloads: [{ labelAr: 'تنزيل ARM64', labelEn: 'Download ARM64', file: 'AGRI-BATTLE-windows-arm64.exe' }],
  },
  {
    icon: '▣',
    ar: 'Android 64-bit',
    en: 'Android 64-bit',
    detailAr: 'ملف APK للتثبيت على أجهزة Android',
    detailEn: 'APK for Android devices',
    downloads: [{ labelAr: 'تنزيل APK', labelEn: 'Download APK', file: 'AGRI-BATTLE-android-64bit.apk' }],
  },
  {
    icon: '🐧',
    ar: 'Linux DEB',
    en: 'Linux DEB',
    detailAr: 'لـ Debian وUbuntu',
    detailEn: 'For Debian and Ubuntu',
    downloads: [
      { labelAr: 'x64', labelEn: 'x64', file: 'AGRI-BATTLE-linux-x64.deb' },
      { labelAr: 'ARM64', labelEn: 'ARM64', file: 'AGRI-BATTLE-linux-arm64.deb' },
    ],
  },
  {
    icon: '🐧',
    ar: 'Linux RPM',
    en: 'Linux RPM',
    detailAr: 'لـ Fedora وRed Hat',
    detailEn: 'For Fedora and Red Hat',
    downloads: [
      { labelAr: 'x64', labelEn: 'x64', file: 'AGRI-BATTLE-linux-x64.rpm' },
      { labelAr: 'ARM64', labelEn: 'ARM64', file: 'AGRI-BATTLE-linux-arm64.rpm' },
    ],
  },
  {
    icon: '🐧',
    ar: 'Linux AppImage',
    en: 'Linux AppImage',
    detailAr: 'يعمل دون تثبيت تقليدي',
    detailEn: 'Runs without a traditional installation',
    downloads: [
      { labelAr: 'x64', labelEn: 'x64', file: 'AGRI-BATTLE-linux-x64.AppImage' },
      { labelAr: 'ARM64', labelEn: 'ARM64', file: 'AGRI-BATTLE-linux-arm64.AppImage' },
    ],
  },
]

export function DownloadPage({ language }: DownloadPageProps) {
  const ar = language === 'ar'

  return (
    <section className="app-page downloads-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'AGRI BATTLE على جهازك' : 'AGRI BATTLE ON YOUR DEVICE'}</span>
        <h1>{ar ? 'حمّل التطبيق الآن' : 'Download the app'}</h1>
        <p>{ar
          ? 'اختر نظام جهازك ومعماريته لبدء التنزيل مباشرة.'
          : 'Choose your device and architecture to download the installer directly.'}</p>
        <a className="button button-primary download-primary-action" href={directDownloadUrl(platforms[0].downloads[0].file)}>
          {ar ? 'تنزيل Windows x64' : 'Download Windows x64'} <span aria-hidden="true">↓</span>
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
            <div className="download-actions">
              {platform.downloads.map((download) => (
                <a className="button button-outline download-button" href={directDownloadUrl(download.file)} key={download.file}>
                  {ar ? download.labelAr : download.labelEn} <span aria-hidden="true">↓</span>
                </a>
              ))}
            </div>
          </article>
        ))}
      </div>

      <aside className="download-note">
        <strong>{ar ? 'ملاحظة' : 'Note'}</strong>
        <p>{ar
          ? 'روابط التنزيل تشير إلى أحدث إصدار. إذا لم تتوفر حزمة جهازك بعد، اعرض جميع الإصدارات أو ثبّت نسخة الويب كتطبيق PWA. تحتاج التطبيقات إلى اتصال بالإنترنت.'
          : 'Download links point to the latest release. If your package is not available yet, view all releases or install the web app as a PWA. The apps require an internet connection.'}</p>
        <a className="download-releases-link" href={releasesUrl} target="_blank" rel="noreferrer">
          {ar ? 'عرض كل الإصدارات' : 'View all releases'} <span aria-hidden="true">↗</span>
        </a>
      </aside>
    </section>
  )
}
