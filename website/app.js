const REPO = "mozrg/Slate";

const STRINGS = {
  ru: {
    navFeatures: "Возможности",
    navReleases: "Версии",
    navDownload: "Скачать",
    heroTitle: "Быстрый лаунчер Minecraft на Rust",
    heroSub:
      "Офлайн-профили со скинами и прямой вход Microsoft, встроенный P2P-мультиплеер без Radmin VPN, умный импорт сборок и каталог Modrinth + GitHub без API-ключей.",
    heroDownload: "Скачать установщик (.exe)",
    heroPortable: "Портативный .exe",
    heroSource: "Исходный код",
    tabInstances: "Сборки",
    tabBrowse: "Каталог модов",
    tabConsole: "Консоль",
    statMods: "Моды",
    statRam: "Память",
    mockPlay: "Играть",
    mockBrowse: "Каталог",
    mockUrl: "По ссылке",
    mockInstall: "Установить",
    featuresTitle: "Устроен на скорости и контроле",
    featuresSub:
      "Никакого Electron, навязанной регистрации или рекламных баннеров — только нативный Rust и чистый интерфейс.",
    f1Title: "Многопоточная загрузка с проверкой SHA-1",
    f1Body:
      "Клиент, библиотеки и тысячи игровых ассетов загружаются параллельно до 48 потоков с общим кешем между всеми сборками и атомарной записью файлов.",
    f2Title: "Скины в игре, офлайн и Microsoft",
    f2Body:
      "Мгновенные локальные профили с собственным скином и плащом (PNG или по нику) или прямой вход Microsoft во встроенном окне — без чужих лаунчеров.",
    f3Title: "Встроенная совместная игра без VPN",
    f3Body:
      "Откройте мир для сети и отправьте другу код приглашения на базе iroh P2P — мир сам появится в списке LAN без Hamachi и Radmin VPN.",
    f4Title: "Умный импорт сборок, Modrinth + GitHub и автообновления",
    f4Body:
      "Перетаскивайте ZIP-сборки, .mrpack и .jar с предпросмотром содержимого, скачивайте моды с Modrinth и GitHub без API-ключей и обновляйтесь в один клик.",
    releasesTitle: "Релизы",
    releasesSub:
      "Сборки публикуются напрямую из репозитория GitHub с автоматической проверкой обновлений внутри лаунчера.",
    allReleases: "Все релизы на GitHub",
    loadingReleases: "Загрузка списка релизов из github.com/mozrg/Slate",
    noReleasesYet: "Первый релиз собирается в GitHub Actions — скоро появится здесь",
    downloadSetup: "Скачать",
    latestTag: "Последняя",
    footerNote: "Открытый лаунчер Minecraft на Rust и Tauri v2",
  },
  en: {
    navFeatures: "Features",
    navReleases: "Releases",
    navDownload: "Download",
    heroTitle: "Fast Minecraft launcher built in Rust",
    heroSub:
      "Offline profiles with custom skins and direct Microsoft sign-in, built-in P2P co-op without Hamachi or Radmin VPN, smart modpack import, and key-free Modrinth + GitHub browsing.",
    heroDownload: "Download installer (.exe)",
    heroPortable: "Portable .exe",
    heroSource: "Source code",
    tabInstances: "Instances",
    tabBrowse: "Browse mods",
    tabConsole: "Console",
    statMods: "Mods",
    statRam: "Memory",
    mockPlay: "Play",
    mockBrowse: "Browse",
    mockUrl: "From URL",
    mockInstall: "Install",
    featuresTitle: "Built for speed and control",
    featuresSub:
      "No Electron bloat, forced accounts, or ad banners — native Rust downloading paired with a quiet desktop interface.",
    f1Title: "Multi-threaded downloads with SHA-1 verification",
    f1Body:
      "Game client, Maven libraries and assets download concurrently up to 48 streams with a shared cache across all instances.",
    f2Title: "In-game skins, offline & Microsoft",
    f2Body:
      "Create offline profiles with custom PNG skins and capes (applied automatically in-game) or sign in directly through Microsoft without third-party launcher IDs.",
    f3Title: "Built-in P2P multiplayer without VPN",
    f3Body:
      "Open a world to LAN and share a one-time iroh P2P invite code — friends see the world automatically in Multiplayer without Hamachi or Radmin VPN.",
    f4Title: "Smart modpack import, key-free catalog & auto-updates",
    f4Body:
      "Drop ZIP modpacks, .mrpack or .jar files with full archive inspection, browse Modrinth and GitHub without API keys, and update in one click.",
    releasesTitle: "Releases",
    releasesSub:
      "Installers are built directly from GitHub and checked automatically inside the launcher.",
    allReleases: "All releases on GitHub",
    loadingReleases: "Loading releases from github.com/mozrg/Slate",
    noReleasesYet: "The first release is being built in GitHub Actions and will appear here shortly",
    downloadSetup: "Download",
    latestTag: "Latest",
    footerNote: "Open-source Minecraft launcher on Rust and Tauri v2",
  },
};

let currentLang = "ru";
let cachedReleases = [];

function formatBytes(bytes) {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Intl.DateTimeFormat(currentLang === "ru" ? "ru-RU" : "en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

function pickInstaller(assets) {
  if (!Array.isArray(assets)) return null;
  return (
    assets.find((a) => /^Slate-Setup-x64\.exe$/i.test(a.name)) ||
    assets.find((a) => /setup\.exe$/i.test(a.name)) ||
    assets.find((a) => /\.msi$/i.test(a.name)) ||
    assets.find((a) => /\.exe$/i.test(a.name)) ||
    null
  );
}

function pickPortable(assets) {
  if (!Array.isArray(assets)) return null;
  return assets.find((a) => /portable.*\.exe$/i.test(a.name)) || null;
}

function applyLanguage(lang) {
  currentLang = lang;
  document.documentElement.lang = lang;
  const dict = STRINGS[lang];
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  });
  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.getAttribute("data-lang") === lang);
  });
  const activeTab = document.querySelector(".preview-nav-item.is-active");
  if (activeTab) {
    const titleEl = document.getElementById("preview-page-title");
    const labelSpan = activeTab.querySelector("[data-i18n]");
    if (titleEl && labelSpan) titleEl.textContent = labelSpan.textContent;
  }
  renderReleases();
}

function renderReleases() {
  const container = document.getElementById("releases-list");
  if (!container) return;
  const dict = STRINGS[currentLang];

  if (!cachedReleases.length) {
    container.innerHTML = `<div class="release-card mono muted">${dict.noReleasesYet}</div>`;
    return;
  }

  container.innerHTML = cachedReleases
    .slice(0, 5)
    .map((rel, idx) => {
      const asset = pickInstaller(rel.assets);
      const dlHref = asset ? asset.browser_download_url : rel.html_url;
      const sizeText = asset ? formatBytes(asset.size) : "";
      const notes = (rel.body || "").trim().split("\n").slice(0, 4).join("\n");
      return `
        <div class="release-card">
          <div class="release-main">
            <div class="release-top">
              <span class="release-tag mono">${rel.tag_name}</span>
              ${idx === 0 ? `<span class="release-latest mono">${dict.latestTag}</span>` : ""}
              <span class="mono muted" style="font-size:12px">${formatDate(rel.published_at)}</span>
            </div>
            ${notes ? `<p class="release-notes">${notes.replace(/</g, "&lt;")}</p>` : ""}
          </div>
          <div class="release-actions">
            ${sizeText ? `<span class="mono muted" style="font-size:12px">${sizeText}</span>` : ""}
            <a href="${dlHref}" class="btn ${idx === 0 ? "btn-primary btn-sm" : "btn-secondary"}">${dict.downloadSetup}</a>
          </div>
        </div>
      `;
    })
    .join("");
}

async function fetchReleases() {
  try {
    const resp = await fetch(`https://api.github.com/repos/${REPO}/releases`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!resp.ok) throw new Error("GitHub API unavailable");
    const list = await resp.json();
    cachedReleases = Array.isArray(list) ? list : [];

    if (cachedReleases.length > 0) {
      const latest = cachedReleases[0];
      const asset = pickInstaller(latest.assets);
      const portable = pickPortable(latest.assets);
      const badge = document.getElementById("version-badge-text");
      const previewVer = document.getElementById("preview-ver");
      const fileMeta = document.getElementById("hero-file-meta");
      const heroBtn = document.getElementById("hero-download-btn");
      const portableBtn = document.getElementById("hero-portable-btn");
      const navBtn = document.getElementById("nav-download-btn");

      if (badge) {
        badge.textContent = `${latest.tag_name} · Windows x64 · Rust + Tauri v2`;
      }
      if (previewVer) {
        previewVer.textContent = latest.tag_name.replace(/^v/i, "");
      }
      if (asset) {
        if (heroBtn) {
          heroBtn.href = asset.browser_download_url;
          heroBtn.setAttribute("download", asset.name);
        }
        if (navBtn) {
          navBtn.href = asset.browser_download_url;
          navBtn.setAttribute("download", asset.name);
        }
        if (fileMeta) {
          fileMeta.textContent = `${asset.name} · ${formatBytes(asset.size)} · Windows 10 / 11 (x64)`;
        }
      }
      if (portable && portableBtn) {
        portableBtn.href = portable.browser_download_url;
        portableBtn.setAttribute("download", portable.name);
      }
    }
  } catch {
    cachedReleases = [];
  } finally {
    renderReleases();
  }
}

// Language toggle
document.querySelectorAll(".lang-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const lang = btn.getAttribute("data-lang");
    if (lang && STRINGS[lang]) applyLanguage(lang);
  });
});

// Interactive preview tabs
document.querySelectorAll(".preview-nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.getAttribute("data-tab");
    document.querySelectorAll(".preview-nav-item").forEach((b) => {
      const active = b === btn;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".preview-pane").forEach((pane) => {
      pane.classList.toggle("is-active", pane.getAttribute("data-pane") === tab);
    });
    const titleEl = document.getElementById("preview-page-title");
    const labelSpan = btn.querySelector("[data-i18n]");
    if (titleEl && labelSpan) titleEl.textContent = labelSpan.textContent;
  });
});

applyLanguage("ru");
fetchReleases();
