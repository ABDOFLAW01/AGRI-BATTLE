type DownloadPageProps = {
  language: 'ar' | 'en'
}

const releaseUrl = 'https://github.com/ABDOFLAW01/AGRI-BATTLE/releases/tag/app-v1.0.2'
const releasesUrl = 'https://github.com/ABDOFLAW01/AGRI-BATTLE/releases'
const directDownloadUrl = (file: string) => `${releaseUrl.replace('/tag/', '/download/')}/${file}`

const platforms = [
  {
    icon: '⊞',
    ar: 'Windows 64-bit',
    en: 'Windows x64',
    detailAr: 'مثبّت EXE لأجهزة Intel وAMD',
    detailEn: 'EXE installer for Intel and AMD PCs',
    downloads: [{ labelAr: 'تنزيل x64', labelEn: 'Download x64', file: 'AGRI.BATTLE.Setup.1.0.2.exe' }],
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
    ar: 'Linux DEB 64-bit',
    en: 'Linux DEB x64',
    detailAr: 'لـ Debian وUbuntu',
    detailEn: 'For Debian and Ubuntu',
    downloads: [{ labelAr: 'تنزيل DEB', labelEn: 'Download DEB', file: 'agri-battle-desktop_1.0.2_amd64.deb' }],
  },
  {
    icon: '🐧',
    ar: 'Linux AppImage 64-bit',
    en: 'Linux AppImage x64',
    detailAr: 'يعمل دون تثبيت تقليدي',
    detailEn: 'Runs without a traditional installation',
    downloads: [{ labelAr: 'تنزيل AppImage', labelEn: 'Download AppImage', file: 'AGRI.BATTLE-1.0.2.AppImage' }],
  },
]

const unavailablePlatforms = [
  { icon: '⊞', ar: 'Windows ARM64', en: 'Windows ARM64' },
  { icon: '🐧', ar: 'Linux RPM', en: 'Linux RPM' },
  { icon: '🐧', ar: 'Linux ARM64', en: 'Linux ARM64' },
]

export function DownloadPage({ language }: DownloadPageProps) {
  const ar = language === 'ar'

  return (
    <section className="app-page downloads-page">
      <header className="page-heading">
        <span className="page-kicker">{ar ? 'AGRI BATTLE على جهازك' : 'AGRI BATTLE ON YOUR DEVICE'}</span>
        <h1>{ar ? 'حمّل التطبيق الآن' : 'Download the app'}</h1>
        <p>{ar
          ? 'روابط مباشرة لملفات الإصدار app-v1.0.2 المنشورة.'
          : 'Direct links to the files published in release app-v1.0.2.'}</p>
        <a className="button button-primary download-primary-action" href={directDownloadUrl('AGRI.BATTLE.Setup.1.0.2.exe')}>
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
        {unavailablePlatforms.map((platform) => (
          <article className="page-card download-card download-card-unavailable" key={platform.en}>
            <span className="download-platform-icon" aria-hidden="true">{platform.icon}</span>
            <div>
              <h2>{ar ? platform.ar : platform.en}</h2>
              <p>{ar ? 'غير متاح في الإصدار الحالي' : 'Not available in the current release'}</p>
            </div>
            <span className="download-unavailable">{ar ? 'قريبًا' : 'Coming soon'}</span>
          </article>
        ))}
      </div>

      <aside className="download-note">
        <strong>{ar ? 'ملاحظة' : 'Note'}</strong>
        <p>{ar
          ? 'هذا الإصدار لا يحتوي على Windows ARM64 أو Linux RPM. يمكنك مراجعة الإصدارات الأحدث، أو تثبيت نسخة الويب كتطبيق PWA. تحتاج التطبيقات إلى اتصال بالإنترنت.'
          : 'This release does not include Windows ARM64 or Linux RPM packages. Check newer releases or install the web app as a PWA. The apps require an internet connection.'}</p>
        <a className="download-releases-link" href={releasesUrl} target="_blank" rel="noreferrer">
          {ar ? 'عرض كل الإصدارات' : 'View all releases'} <span aria-hidden="true">↗</span>
        </a>
      </aside>
    </section>
  )
}
