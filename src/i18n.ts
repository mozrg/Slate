import type { LanguageCode } from "./types";

export interface LocaleStrings {
  languageName: string;
  nav: {
    workspace: string;
    instances: string;
    browse: string;
    coop: string;
    accounts: string;
    console: string;
    settings: string;
    pinnedInstances: string;
    searchShortcut: string;
  };
  common: {
    search: string;
    cancel: string;
    save: string;
    saved: string;
    create: string;
    delete: string;
    duplicate: string;
    close: string;
    openFolder: string;
    refresh: string;
    install: string;
    installing: string;
    installed: string;
    copy: string;
    copied: string;
    loading: string;
    noResults: string;
    allVersions: string;
    allLoaders: string;
    stable: string;
    offline: string;
    microsoft: string;
    running: string;
    preparing: string;
    idle: string;
    active: string;
    use: string;
    mb: string;
    gb: string;
    threads: string;
    files: string;
  };
  instances: {
    title: string;
    newInstance: string;
    play: string;
    stop: string;
    configure: string;
    allInstances: string;
    installedContent: string;
    noInstancesTitle: string;
    noInstancesHint: string;
    noModsHint: string;
    browseModsForInstance: string;
    modsCount: string;
    memory: string;
    javaRuntime: string;
    playtime: string;
    lastPlayed: string;
    neverPlayed: string;
    autoJava: string;
    downloadJava: string;
    createModalTitle: string;
    nameLabel: string;
    namePlaceholder: string;
    mcVersionLabel: string;
    includeSnapshots: string;
    loaderLabel: string;
    loaderVersionLabel: string;
    memoryLabel: string;
    editModalTitle: string;
    jvmArgsLabel: string;
    resolutionLabel: string;
    customJavaLabel: string;
    deleteConfirm: string;
    contentMods: string;
    contentPacks: string;
    contentShaders: string;
    modFilesDir: string;
    accentColorLabel: string;
    iconLabel: string;
    chooseIcon: string;
    resetIcon: string;
    notesLabel: string;
    notesPlaceholder: string;
    importFile: string;
  };
  browse: {
    title: string;
    targetInstance: string;
    noTargetInstance: string;
    sourceModrinth: string;
    sourceGithub: string;
    sourceCurseForge: string;
    kindMod: string;
    kindResourcepack: string;
    kindShader: string;
    kindModpack: string;
    sortRelevance: string;
    sortDownloads: string;
    sortUpdated: string;
    sortNewest: string;
    filterByInstance: string;
    curseforgeKeyMissingTitle: string;
    curseforgeKeyMissingBody: string;
    openSettings: string;
    downloadsLabel: string;
    versionsTitle: string;
    dependenciesNotice: string;
    installAsInstance: string;
    openWebsite: string;
    modInstalledNotice: string;
    modpackInstalledNotice: string;
  };
  accounts: {
    title: string;
    activeAccount: string;
    noAccountTitle: string;
    noAccountHint: string;
    offlineSection: string;
    offlineHint: string;
    usernamePlaceholder: string;
    addOffline: string;
    microsoftSection: string;
    microsoftHint: string;
    signInMicrosoft: string;
    deviceCodeStep: string;
    openLink: string;
    waitingApproval: string;
    savedAccounts: string;
    uuidLabel: string;
    skinSection: string;
    skinAppliedHint: string;
    uploadSkinPng: string;
    fetchByNick: string;
    nickSkinPlaceholder: string;
    applyNickSkin: string;
    modelLabel: string;
    modelClassic: string;
    modelSlim: string;
    capeLabel: string;
    uploadCapePng: string;
    resetSkin: string;
    frontView: string;
    backView: string;
  };
  coop: {
    title: string;
    subtitle: string;
    hostTitle: string;
    hostHint: string;
    joinTitle: string;
    joinHint: string;
    portLabel: string;
    roomNameLabel: string;
    roomNamePlaceholder: string;
    startHost: string;
    stopSession: string;
    inviteCodeLabel: string;
    invitePlaceholder: string;
    connect: string;
    connecting: string;
    detectedLan: string;
    usePort: string;
    activeHost: string;
    activeGuest: string;
    directAddress: string;
    lanBroadcastActive: string;
    peersLabel: string;
    streamsLabel: string;
    trafficLabel: string;
    offlineTip: string;
    howItWorks1: string;
    howItWorks2: string;
    howItWorks3: string;
  };
  console: {
    title: string;
    clear: string;
    copyAll: string;
    autoScroll: string;
    filterPlaceholder: string;
    emptyState: string;
    levelAll: string;
    pidLabel: string;
    exitCodeLabel: string;
  };
  settings: {
    title: string;
    languageSection: string;
    languageLabel: string;
    languageHint: string;
    javaSection: string;
    detectedRuntimes: string;
    noJavaFound: string;
    downloadTemurin: string;
    defaultMemoryLabel: string;
    systemMemoryNote: string;
    defaultJvmLabel: string;
    downloadsSection: string;
    concurrencyLabel: string;
    concurrencyHint: string;
    dataDirLabel: string;
    dotMinecraftLabel: string;
    servicesSection: string;
    curseforgeKeyLabel: string;
    curseforgeKeyHint: string;
    curseforgeGetKey: string;
    microsoftClientIdLabel: string;
    microsoftClientIdHint: string;
  };
  palette: {
    placeholder: string;
    groupActions: string;
    groupInstances: string;
    groupNavigation: string;
  };
  splash: {
    init: string;
    loadingJava: string;
    loadingInstances: string;
    ready: string;
  };
  import: {
    addByUrl: string;
    urlTitle: string;
    urlHint: string;
    inspect: string;
    cursePackWarning: string;
    dropTitle: string;
    dropTarget: string;
    dropModpackOnly: string;
    importedNotice: string;
    dropHintInline: string;
    reviewTitle: string;
    modeNewInstance: string;
    modeIntoInstance: string;
    detectedModpack: string;
    detectedMods: string;
    detectedShader: string;
    detectedResourcepack: string;
    contentsPreview: string;
    configsShort: string;
    confirmImport: string;
    chooseFiles: string;
  };
  updater: {
    sectionTitle: string;
    currentVersion: string;
    checkUpdates: string;
    checking: string;
    upToDate: string;
    available: string;
    installUpdate: string;
    downloading: string;
    viewRelease: string;
  };
}

export const LOCALES: Record<LanguageCode, LocaleStrings> = {
  ru: {
    languageName: "Русский",
    nav: {
      workspace: "Разделы",
      instances: "Сборки",
      browse: "Каталог модов",
      coop: "Совместная игра",
      accounts: "Аккаунты",
      console: "Консоль",
      settings: "Настройки",
      pinnedInstances: "Быстрый доступ",
      searchShortcut: "Поиск",
    },
    common: {
      search: "Поиск",
      cancel: "Отмена",
      save: "Сохранить",
      saved: "Сохранено",
      create: "Создать",
      delete: "Удалить",
      duplicate: "Дублировать",
      close: "Закрыть",
      openFolder: "Папка",
      refresh: "Обновить",
      install: "Установить",
      installing: "Установка",
      installed: "Установлено",
      copy: "Копировать",
      copied: "Скопировано",
      loading: "Загрузка",
      noResults: "Ничего не найдено",
      allVersions: "Все версии",
      allLoaders: "Все загрузчики",
      stable: "стабильная",
      offline: "Офлайн",
      microsoft: "Microsoft",
      running: "Запущена",
      preparing: "Подготовка",
      idle: "Готова",
      active: "Активный",
      use: "Выбрать",
      mb: "МБ",
      gb: "ГБ",
      threads: "потоков",
      files: "файлов",
    },
    instances: {
      title: "Сборки",
      newInstance: "Новая сборка",
      play: "Играть",
      stop: "Остановить",
      configure: "Параметры",
      allInstances: "Все сборки",
      installedContent: "Установленный контент",
      noInstancesTitle: "Сборок пока нет",
      noInstancesHint: "Создайте первую сборку с нужной версией Minecraft и загрузчиком модов",
      noModsHint: "В этой сборке пока нет модов",
      browseModsForInstance: "Открыть каталог",
      modsCount: "Моды",
      memory: "Память",
      javaRuntime: "Java",
      playtime: "Время в игре",
      lastPlayed: "Последний запуск",
      neverPlayed: "Не запускалась",
      autoJava: "Автовыбор",
      downloadJava: "Скачать",
      createModalTitle: "Новая сборка",
      nameLabel: "Название",
      namePlaceholder: "Выживание 1.21",
      mcVersionLabel: "Версия Minecraft",
      includeSnapshots: "Снапшоты",
      loaderLabel: "Загрузчик",
      loaderVersionLabel: "Версия загрузчика",
      memoryLabel: "Выделенная память",
      editModalTitle: "Параметры сборки",
      jvmArgsLabel: "Аргументы JVM",
      resolutionLabel: "Разрешение окна",
      customJavaLabel: "Среда Java",
      deleteConfirm: "Удалить сборку и все её файлы",
      contentMods: "Моды",
      contentPacks: "Ресурспаки",
      contentShaders: "Шейдеры",
      modFilesDir: "Папка модов",
      accentColorLabel: "Цвет акцента",
      iconLabel: "Иконка сборки",
      chooseIcon: "Выбрать изображение",
      resetIcon: "Сбросить",
      notesLabel: "Заметка",
      notesPlaceholder: "Короткое описание сборки",
      importFile: "Импорт файла",
    },
    browse: {
      title: "Каталог модов",
      targetInstance: "Сборка",
      noTargetInstance: "Создайте сборку для установки",
      sourceModrinth: "Modrinth",
      sourceGithub: "GitHub",
      sourceCurseForge: "CurseForge",
      kindMod: "Моды",
      kindResourcepack: "Ресурспаки",
      kindShader: "Шейдеры",
      kindModpack: "Модпаки",
      sortRelevance: "Релевантность",
      sortDownloads: "Загрузки",
      sortUpdated: "Обновлённые",
      sortNewest: "Новые",
      filterByInstance: "Фильтр по сборке",
      curseforgeKeyMissingTitle: "Нужен API-ключ CurseForge",
      curseforgeKeyMissingBody: "CurseForge требует бесплатный ключ разработчика для доступа к API. Вставьте его в настройках или используйте Modrinth без ключа.",
      openSettings: "Открыть настройки",
      downloadsLabel: "загрузок",
      versionsTitle: "Доступные версии",
      dependenciesNotice: "Обязательные зависимости ставятся автоматически",
      installAsInstance: "Создать сборку",
      openWebsite: "Страница проекта",
      modInstalledNotice: "Установлено в сборку",
      modpackInstalledNotice: "Модпак установлен как новая сборка",
    },
    accounts: {
      title: "Аккаунты",
      activeAccount: "Текущий профиль",
      noAccountTitle: "Профиль не выбран",
      noAccountHint: "Добавьте офлайн-никнейм для мгновенного запуска или подключите Microsoft",
      offlineSection: "Офлайн-аккаунт",
      offlineHint: "Мгновенный запуск без входа в Microsoft. Генерирует стандартный UUID игрока.",
      usernamePlaceholder: "Никнейм игрока",
      addOffline: "Добавить профиль",
      microsoftSection: "Аккаунт Microsoft",
      microsoftHint: "Прямой вход через официальное окно Microsoft внутри Slate без сторонних лаунчеров.",
      signInMicrosoft: "Войти через Microsoft",
      deviceCodeStep: "Откройте страницу входа и введите этот код",
      openLink: "Открыть microsoft.com/link",
      waitingApproval: "Ожидание подтверждения в браузере",
      savedAccounts: "Сохранённые профили",
      uuidLabel: "UUID",
      skinSection: "Скин и плащ",
      skinAppliedHint: "Применяется в игре автоматически через встроенный локальный сервер скинов или профиль Microsoft.",
      uploadSkinPng: "Загрузить PNG скина",
      fetchByNick: "Взять скин по нику Minecraft",
      nickSkinPlaceholder: "Например: Notch",
      applyNickSkin: "Применить",
      modelLabel: "Модель рук",
      modelClassic: "Classic (Steve)",
      modelSlim: "Slim (Alex)",
      capeLabel: "Плащ",
      uploadCapePng: "Загрузить плащ PNG",
      resetSkin: "Сбросить",
      frontView: "Спереди",
      backView: "Сзади",
    },
    coop: {
      title: "Совместная игра",
      subtitle: "Прямое шифрованное P2P-подключение через iroh без Hamachi, Radmin VPN и проброса портов",
      hostTitle: "Создать комнату",
      hostHint: "Откройте мир для сети в Minecraft или укажите порт локального сервера — Slate сгенерирует код приглашения.",
      joinTitle: "Подключиться к другу",
      joinHint: "Вставьте код приглашения от хоста — мир автоматически появится в списке сетевых LAN-миров Minecraft.",
      portLabel: "Локальный порт Minecraft",
      roomNameLabel: "Название комнаты",
      roomNamePlaceholder: "Наш мир 1.20.1",
      startHost: "Открыть доступ друзьям",
      stopSession: "Остановить сессию",
      inviteCodeLabel: "Код приглашения",
      invitePlaceholder: "Вставьте код SLATE-...",
      connect: "Подключиться",
      connecting: "Подключение",
      detectedLan: "Обнаружен открытый LAN-мир на порту",
      usePort: "Подставить",
      activeHost: "Комната открыта",
      activeGuest: "Подключено к комнате",
      directAddress: "Адрес прямого подключения",
      lanBroadcastActive: "LAN-объявление активно — мир виден в разделе «Сетевая игра»",
      peersLabel: "Участники",
      streamsLabel: "Потоки",
      trafficLabel: "Трафик",
      offlineTip: "Для совместной игры с офлайн-аккаунтами установите хосту мод LAN Server Properties (online-mode=false).",
      howItWorks1: "1. Войдите в одиночный мир и нажмите «Открыть для сети»",
      howItWorks2: "2. Порт определится сам — нажмите «Открыть доступ друзьям»",
      howItWorks3: "3. Отправьте код другу — ему не нужен VPN или Hamachi",
    },
    console: {
      title: "Консоль",
      clear: "Очистить",
      copyAll: "Копировать лог",
      autoScroll: "Автопрокрутка",
      filterPlaceholder: "Фильтр строк",
      emptyState: "Логи появятся после запуска Minecraft",
      levelAll: "Все",
      pidLabel: "PID",
      exitCodeLabel: "Код выхода",
    },
    settings: {
      title: "Настройки",
      languageSection: "Язык интерфейса",
      languageLabel: "Язык",
      languageHint: "Применяется мгновенно без перезапуска",
      javaSection: "Java и память",
      detectedRuntimes: "Найденные среды Java",
      noJavaFound: "Среды Java не обнаружены",
      downloadTemurin: "Скачать Temurin",
      defaultMemoryLabel: "Память по умолчанию",
      systemMemoryNote: "Доступно в системе",
      defaultJvmLabel: "Базовые аргументы JVM",
      downloadsSection: "Загрузки и хранилище",
      concurrencyLabel: "Параллельные потоки загрузки",
      concurrencyHint: "Больше потоков ускоряет загрузку ассетов и библиотек",
      dataDirLabel: "Папка данных Slate",
      dotMinecraftLabel: "Системная папка .minecraft",
      servicesSection: "Сервисы и API",
      curseforgeKeyLabel: "Ключ API CurseForge",
      curseforgeKeyHint: "Необходим только для поиска и загрузки с CurseForge",
      curseforgeGetKey: "Получить ключ",
      microsoftClientIdLabel: "Microsoft Azure Client ID",
      microsoftClientIdHint: "Необязательно. По умолчанию Slate использует прямой вход Microsoft без сторонних ID.",
    },
    palette: {
      placeholder: "Перейти к сборке, разделу или действию",
      groupActions: "Действия",
      groupInstances: "Сборки",
      groupNavigation: "Разделы",
    },
    splash: {
      init: "Загрузка конфигурации",
      loadingJava: "Поиск сред Java",
      loadingInstances: "Чтение сборок",
      ready: "Готово",
    },
    import: {
      addByUrl: "По ссылке",
      urlTitle: "Добавить по ссылке",
      urlHint: "Вставьте ссылку на репозиторий или релиз GitHub, проект Modrinth либо прямой URL на .jar, .zip или .mrpack",
      inspect: "Проверить",
      cursePackWarning: "Из ZIP CurseForge будут извлечены только файлы overrides. Моды из manifest.json нужно скачать отдельно.",
      dropTitle: "Отпустите файлы для добавления",
      dropTarget: "В сборку",
      dropModpackOnly: "Перетащите .mrpack для создания новой сборки",
      importedNotice: "Добавлено файлов",
      dropHintInline: "Перетащите .jar, .zip или .mrpack в окно",
      reviewTitle: "Импорт файлов и сборок",
      modeNewInstance: "Создать сборку",
      modeIntoInstance: "В существующую сборку",
      detectedModpack: "Сборка",
      detectedMods: "Моды",
      detectedShader: "Шейдерпак",
      detectedResourcepack: "Ресурспак",
      contentsPreview: "Содержимое архива",
      configsShort: "конфигов",
      confirmImport: "Импортировать",
      chooseFiles: "Выбрать файлы",
    },
    updater: {
      sectionTitle: "Обновления Slate",
      currentVersion: "Текущая версия",
      checkUpdates: "Проверить обновления",
      checking: "Проверка",
      upToDate: "Установлена последняя версия",
      available: "Доступна версия",
      installUpdate: "Обновить сейчас",
      downloading: "Загрузка обновления",
      viewRelease: "Список изменений",
    },
  },

  en: {
    languageName: "English",
    nav: {
      workspace: "Workspace",
      instances: "Instances",
      browse: "Browse mods",
      coop: "Multiplayer",
      accounts: "Accounts",
      console: "Console",
      settings: "Settings",
      pinnedInstances: "Quick launch",
      searchShortcut: "Search",
    },
    common: {
      search: "Search",
      cancel: "Cancel",
      save: "Save",
      saved: "Saved",
      create: "Create",
      delete: "Delete",
      duplicate: "Duplicate",
      close: "Close",
      openFolder: "Folder",
      refresh: "Refresh",
      install: "Install",
      installing: "Installing",
      installed: "Installed",
      copy: "Copy",
      copied: "Copied",
      loading: "Loading",
      noResults: "No results found",
      allVersions: "All versions",
      allLoaders: "All loaders",
      stable: "stable",
      offline: "Offline",
      microsoft: "Microsoft",
      running: "Running",
      preparing: "Preparing",
      idle: "Ready",
      active: "Active",
      use: "Select",
      mb: "MB",
      gb: "GB",
      threads: "threads",
      files: "files",
    },
    instances: {
      title: "Instances",
      newInstance: "New instance",
      play: "Play",
      stop: "Stop",
      configure: "Configure",
      allInstances: "All instances",
      installedContent: "Installed content",
      noInstancesTitle: "No instances yet",
      noInstancesHint: "Create your first profile with a Minecraft version and mod loader",
      noModsHint: "No mods installed in this instance",
      browseModsForInstance: "Browse catalog",
      modsCount: "Mods",
      memory: "Memory",
      javaRuntime: "Java",
      playtime: "Playtime",
      lastPlayed: "Last played",
      neverPlayed: "Never launched",
      autoJava: "Auto",
      downloadJava: "Download",
      createModalTitle: "New instance",
      nameLabel: "Name",
      namePlaceholder: "Survival 1.21",
      mcVersionLabel: "Minecraft version",
      includeSnapshots: "Snapshots",
      loaderLabel: "Mod loader",
      loaderVersionLabel: "Loader version",
      memoryLabel: "Allocated memory",
      editModalTitle: "Instance settings",
      jvmArgsLabel: "JVM arguments",
      resolutionLabel: "Window resolution",
      customJavaLabel: "Java runtime",
      deleteConfirm: "Delete this instance and all its files",
      contentMods: "Mods",
      contentPacks: "Resource packs",
      contentShaders: "Shaders",
      modFilesDir: "Mods folder",
      accentColorLabel: "Accent color",
      iconLabel: "Instance icon",
      chooseIcon: "Choose image",
      resetIcon: "Reset",
      notesLabel: "Notes",
      notesPlaceholder: "Short description for this profile",
      importFile: "Import file",
    },
    browse: {
      title: "Browse mods",
      targetInstance: "Instance",
      noTargetInstance: "Create an instance first",
      sourceModrinth: "Modrinth",
      sourceGithub: "GitHub",
      sourceCurseForge: "CurseForge",
      kindMod: "Mods",
      kindResourcepack: "Resource packs",
      kindShader: "Shaders",
      kindModpack: "Modpacks",
      sortRelevance: "Relevance",
      sortDownloads: "Downloads",
      sortUpdated: "Updated",
      sortNewest: "Newest",
      filterByInstance: "Match instance",
      curseforgeKeyMissingTitle: "CurseForge API key required",
      curseforgeKeyMissingBody: "CurseForge requires a free developer API key to query projects. Add your key in Settings, or browse Modrinth with no key required.",
      openSettings: "Open settings",
      downloadsLabel: "downloads",
      versionsTitle: "Available versions",
      dependenciesNotice: "Required dependencies are installed automatically",
      installAsInstance: "Install pack",
      openWebsite: "Project page",
      modInstalledNotice: "Installed into instance",
      modpackInstalledNotice: "Modpack installed as a new instance",
    },
    accounts: {
      title: "Accounts",
      activeAccount: "Active profile",
      noAccountTitle: "No account selected",
      noAccountHint: "Add an offline username to launch immediately, or sign in with Microsoft",
      offlineSection: "Offline account",
      offlineHint: "Launch without signing in to Microsoft. Generates a standard offline player UUID.",
      usernamePlaceholder: "Player username",
      addOffline: "Add profile",
      microsoftSection: "Microsoft account",
      microsoftHint: "Direct sign-in via an official Microsoft window inside Slate with no third-party launchers.",
      signInMicrosoft: "Sign in with Microsoft",
      deviceCodeStep: "Open the verification page and enter this code",
      openLink: "Open microsoft.com/link",
      waitingApproval: "Waiting for browser approval",
      savedAccounts: "Saved profiles",
      uuidLabel: "UUID",
      skinSection: "Skin & cape",
      skinAppliedHint: "Applied in-game automatically via Slate's local skin server or your Microsoft profile.",
      uploadSkinPng: "Upload skin PNG",
      fetchByNick: "Fetch skin by Minecraft username",
      nickSkinPlaceholder: "e.g. Notch",
      applyNickSkin: "Apply",
      modelLabel: "Arm model",
      modelClassic: "Classic (Steve)",
      modelSlim: "Slim (Alex)",
      capeLabel: "Cape",
      uploadCapePng: "Upload cape PNG",
      resetSkin: "Reset",
      frontView: "Front",
      backView: "Back",
    },
    coop: {
      title: "Multiplayer",
      subtitle: "Encrypted peer-to-peer tunneling via iroh — no Hamachi, Radmin VPN, or port forwarding",
      hostTitle: "Host a room",
      hostHint: "Open your world to LAN in Minecraft or enter a local server port to generate an invite code.",
      joinTitle: "Join a friend",
      joinHint: "Paste a friend's invite code and their world automatically appears in your Minecraft LAN list.",
      portLabel: "Local Minecraft port",
      roomNameLabel: "Room name",
      roomNamePlaceholder: "Our World 1.20.1",
      startHost: "Open room to friends",
      stopSession: "Stop session",
      inviteCodeLabel: "Invite code",
      invitePlaceholder: "Paste SLATE-... code",
      connect: "Connect",
      connecting: "Connecting",
      detectedLan: "Detected open LAN world on port",
      usePort: "Use port",
      activeHost: "Hosting room",
      activeGuest: "Connected to room",
      directAddress: "Direct connect address",
      lanBroadcastActive: "LAN broadcast active — world appears automatically in Multiplayer",
      peersLabel: "Peers",
      streamsLabel: "Streams",
      trafficLabel: "Traffic",
      offlineTip: "For offline accounts playing together, install LAN Server Properties (online-mode=false) on the host.",
      howItWorks1: "1. Load your world and click Open to LAN in Minecraft",
      howItWorks2: "2. Slate detects the port — click Open room to friends",
      howItWorks3: "3. Share the invite code — no VPN or Hamachi needed",
    },
    console: {
      title: "Console",
      clear: "Clear",
      copyAll: "Copy log",
      autoScroll: "Auto-scroll",
      filterPlaceholder: "Filter lines",
      emptyState: "Game output will stream here once Minecraft starts",
      levelAll: "All",
      pidLabel: "PID",
      exitCodeLabel: "Exit code",
    },
    settings: {
      title: "Settings",
      languageSection: "Interface language",
      languageLabel: "Language",
      languageHint: "Applies immediately without restarting",
      javaSection: "Java & memory",
      detectedRuntimes: "Detected Java runtimes",
      noJavaFound: "No Java runtimes detected",
      downloadTemurin: "Download Temurin",
      defaultMemoryLabel: "Default memory",
      systemMemoryNote: "System total",
      defaultJvmLabel: "Default JVM arguments",
      downloadsSection: "Downloads & storage",
      concurrencyLabel: "Parallel download threads",
      concurrencyHint: "Higher concurrency speeds up game asset and library downloads",
      dataDirLabel: "Slate data directory",
      dotMinecraftLabel: "System .minecraft folder",
      servicesSection: "Services & API keys",
      curseforgeKeyLabel: "CurseForge API key",
      curseforgeKeyHint: "Only needed for CurseForge search and downloads",
      curseforgeGetKey: "Get API key",
      microsoftClientIdLabel: "Microsoft Azure Client ID",
      microsoftClientIdHint: "Optional. By default Slate uses direct Microsoft sign-in without third-party IDs.",
    },
    palette: {
      placeholder: "Jump to an instance, view or action",
      groupActions: "Actions",
      groupInstances: "Instances",
      groupNavigation: "Navigation",
    },
    splash: {
      init: "Loading configuration",
      loadingJava: "Detecting Java runtimes",
      loadingInstances: "Reading instances",
      ready: "Ready",
    },
    import: {
      addByUrl: "From URL",
      urlTitle: "Add from URL",
      urlHint: "Paste a GitHub repository or release link, a Modrinth project link, or a direct .jar, .zip, or .mrpack URL",
      inspect: "Inspect",
      cursePackWarning: "Only overrides are extracted from CurseForge ZIPs. Download the mods listed in manifest.json separately.",
      dropTitle: "Drop files to add",
      dropTarget: "Into instance",
      dropModpackOnly: "Drop a .mrpack to create a new instance",
      importedNotice: "Imported files",
      dropHintInline: "Drop .jar, .zip or .mrpack files anywhere",
      reviewTitle: "Import files & modpacks",
      modeNewInstance: "Create instance",
      modeIntoInstance: "Add to instance",
      detectedModpack: "Modpack",
      detectedMods: "Mods",
      detectedShader: "Shader pack",
      detectedResourcepack: "Resource pack",
      contentsPreview: "Archive contents",
      configsShort: "configs",
      confirmImport: "Import",
      chooseFiles: "Choose files",
    },
    updater: {
      sectionTitle: "Slate updates",
      currentVersion: "Current version",
      checkUpdates: "Check for updates",
      checking: "Checking",
      upToDate: "Up to date",
      available: "Update available",
      installUpdate: "Update now",
      downloading: "Downloading update",
      viewRelease: "Release notes",
    },
  },

  uk: {
    languageName: "Українська",
    nav: {
      workspace: "Розділи",
      instances: "Збірки",
      browse: "Каталог модів",
      coop: "Спільна гра",
      accounts: "Акаунти",
      console: "Консоль",
      settings: "Налаштування",
      pinnedInstances: "Швидкий доступ",
      searchShortcut: "Пошук",
    },
    common: {
      search: "Пошук",
      cancel: "Скасувати",
      save: "Зберегти",
      saved: "Збережено",
      create: "Створити",
      delete: "Видалити",
      duplicate: "Дублювати",
      close: "Закрити",
      openFolder: "Тека",
      refresh: "Оновити",
      install: "Встановити",
      installing: "Встановлення",
      installed: "Встановлено",
      copy: "Копіювати",
      copied: "Скопійовано",
      loading: "Завантаження",
      noResults: "Нічого не знайдено",
      allVersions: "Усі версії",
      allLoaders: "Усі завантажувачі",
      stable: "стабільна",
      offline: "Офлайн",
      microsoft: "Microsoft",
      running: "Запущена",
      preparing: "Підготовка",
      idle: "Готова",
      active: "Активний",
      use: "Обрати",
      mb: "МБ",
      gb: "ГБ",
      threads: "потоків",
      files: "файлів",
    },
    instances: {
      title: "Збірки",
      newInstance: "Нова збірка",
      play: "Грати",
      stop: "Зупинити",
      configure: "Параметри",
      allInstances: "Усі збірки",
      installedContent: "Встановлений контент",
      noInstancesTitle: "Збірок поки немає",
      noInstancesHint: "Створіть першу збірку з потрібною версією Minecraft та завантажувачем",
      noModsHint: "У цій збірці поки немає модів",
      browseModsForInstance: "Відкрити каталог",
      modsCount: "Моди",
      memory: "Пам'ять",
      javaRuntime: "Java",
      playtime: "Час у грі",
      lastPlayed: "Останній запуск",
      neverPlayed: "Не запускалась",
      autoJava: "Автовибір",
      downloadJava: "Завантажити",
      createModalTitle: "Нова збірка",
      nameLabel: "Назва",
      namePlaceholder: "Виживання 1.21",
      mcVersionLabel: "Версія Minecraft",
      includeSnapshots: "Снапшоти",
      loaderLabel: "Завантажувач",
      loaderVersionLabel: "Версія завантажувача",
      memoryLabel: "Виділена пам'ять",
      editModalTitle: "Параметри збірки",
      jvmArgsLabel: "Аргументи JVM",
      resolutionLabel: "Роздільна здатність",
      customJavaLabel: "Середовище Java",
      deleteConfirm: "Видалити збірку та всі її файли",
      contentMods: "Моди",
      contentPacks: "Ресурспаки",
      contentShaders: "Шейдери",
      modFilesDir: "Тека модів",
      accentColorLabel: "Колір акценту",
      iconLabel: "Іконка збірки",
      chooseIcon: "Обрати зображення",
      resetIcon: "Скинути",
      notesLabel: "Нотатка",
      notesPlaceholder: "Короткий опис збірки",
      importFile: "Імпорт файлу",
    },
    browse: {
      title: "Каталог модів",
      targetInstance: "Збірка",
      noTargetInstance: "Створіть збірку для встановлення",
      sourceModrinth: "Modrinth",
      sourceGithub: "GitHub",
      sourceCurseForge: "CurseForge",
      kindMod: "Моди",
      kindResourcepack: "Ресурспаки",
      kindShader: "Шейдери",
      kindModpack: "Модпаки",
      sortRelevance: "Релевантність",
      sortDownloads: "Завантаження",
      sortUpdated: "Оновлені",
      sortNewest: "Нові",
      filterByInstance: "Фільтр за збіркою",
      curseforgeKeyMissingTitle: "Потрібен API-ключ CurseForge",
      curseforgeKeyMissingBody: "CurseForge вимагає безкоштовний ключ розробника для API. Додайте його в налаштуваннях або використовуйте Modrinth без ключа.",
      openSettings: "Відкрити налаштування",
      downloadsLabel: "завантажень",
      versionsTitle: "Доступні версії",
      dependenciesNotice: "Обов'язкові залежності встановлюються автоматично",
      installAsInstance: "Створити збірку",
      openWebsite: "Сторінка проєкту",
      modInstalledNotice: "Встановлено до збірки",
      modpackInstalledNotice: "Модпак встановлено як нову збірку",
    },
    accounts: {
      title: "Акаунти",
      activeAccount: "Активний профіль",
      noAccountTitle: "Профіль не обрано",
      noAccountHint: "Додайте офлайн-нікнейм для миттєвого запуску або увійдіть через Microsoft",
      offlineSection: "Офлайн-акаунт",
      offlineHint: "Миттєвий запуск без входу в Microsoft. Генерує стандартний UUID гравця.",
      usernamePlaceholder: "Нікнейм гравця",
      addOffline: "Додати профіль",
      microsoftSection: "Акаунт Microsoft",
      microsoftHint: "Прямий вхід через офіційне вікно Microsoft всередині Slate без сторонніх лаунчерів.",
      signInMicrosoft: "Увійти через Microsoft",
      deviceCodeStep: "Відкрийте сторінку входу та введіть цей код",
      openLink: "Відкрити microsoft.com/link",
      waitingApproval: "Очікування підтвердження у браузері",
      savedAccounts: "Збережені профілі",
      uuidLabel: "UUID",
      skinSection: "Скін і плащ",
      skinAppliedHint: "Застосовується у грі автоматично через локальний сервер скінів Slate або профіль Microsoft.",
      uploadSkinPng: "Завантажити PNG скіна",
      fetchByNick: "Взяти скін за ніком Minecraft",
      nickSkinPlaceholder: "Наприклад: Notch",
      applyNickSkin: "Застосувати",
      modelLabel: "Модель рук",
      modelClassic: "Classic (Steve)",
      modelSlim: "Slim (Alex)",
      capeLabel: "Плащ",
      uploadCapePng: "Завантажити плащ PNG",
      resetSkin: "Скинути",
      frontView: "Спереду",
      backView: "Ззаду",
    },
    coop: {
      title: "Спільна гра",
      subtitle: "Пряме P2P-з'єднання через iroh без Hamachi, Radmin VPN та прокидання портів",
      hostTitle: "Створити кімнату",
      hostHint: "Відкрийте світ для мережі в Minecraft або вкажіть порт сервера — Slate створить код запрошення.",
      joinTitle: "Приєднатися до друга",
      joinHint: "Вставте код запрошення від хоста — світ автоматично з'явиться у списку LAN-світів Minecraft.",
      portLabel: "Локальний порт Minecraft",
      roomNameLabel: "Назва кімнати",
      roomNamePlaceholder: "Наш світ 1.20.1",
      startHost: "Відкрити доступ друзям",
      stopSession: "Зупинити сесію",
      inviteCodeLabel: "Код запрошення",
      invitePlaceholder: "Вставте код SLATE-...",
      connect: "Приєднатися",
      connecting: "З'єднання",
      detectedLan: "Виявлено відкритий LAN-світ на порту",
      usePort: "Підставити",
      activeHost: "Кімната відкрита",
      activeGuest: "Підключено до кімнати",
      directAddress: "Адреса прямого підключення",
      lanBroadcastActive: "LAN-оголошення активне — світ видно в розділі «Мережева гра»",
      peersLabel: "Учасники",
      streamsLabel: "Потоки",
      trafficLabel: "Трафік",
      offlineTip: "Для гри з офлайн-акаунтами встановіть хосту мод LAN Server Properties (online-mode=false).",
      howItWorks1: "1. Зайдіть у світ і натисніть «Відкрити для мережі»",
      howItWorks2: "2. Порт визначиться сам — натисніть «Відкрити доступ друзям»",
      howItWorks3: "3. Надішліть код другу — VPN або Hamachi не потрібні",
    },
    console: {
      title: "Консоль",
      clear: "Очистити",
      copyAll: "Копіювати лог",
      autoScroll: "Автопрокрутка",
      filterPlaceholder: "Фільтр рядків",
      emptyState: "Логи з'являться після запуску Minecraft",
      levelAll: "Усі",
      pidLabel: "PID",
      exitCodeLabel: "Код виходу",
    },
    settings: {
      title: "Налаштування",
      languageSection: "Мова інтерфейсу",
      languageLabel: "Мова",
      languageHint: "Застосовується миттєво без перезапуску",
      javaSection: "Java та пам'ять",
      detectedRuntimes: "Знайдені середовища Java",
      noJavaFound: "Середовища Java не знайдено",
      downloadTemurin: "Завантажити Temurin",
      defaultMemoryLabel: "Пам'ять за замовчуванням",
      systemMemoryNote: "Доступно в системі",
      defaultJvmLabel: "Базові аргументи JVM",
      downloadsSection: "Завантаження та сховище",
      concurrencyLabel: "Паралельні потоки завантаження",
      concurrencyHint: "Більше потоків прискорює завантаження асетів та бібліотек",
      dataDirLabel: "Тека даних Slate",
      dotMinecraftLabel: "Системна тека .minecraft",
      servicesSection: "Сервіси та API",
      curseforgeKeyLabel: "Ключ API CurseForge",
      curseforgeKeyHint: "Потрібен лише для пошуку та завантаження з CurseForge",
      curseforgeGetKey: "Отримати ключ",
      microsoftClientIdLabel: "Microsoft Azure Client ID",
      microsoftClientIdHint: "Необов'язково. Типово Slate використовує прямий вхід Microsoft без сторонніх ID.",
    },
    palette: {
      placeholder: "Перейти до збірки, розділу або дії",
      groupActions: "Дії",
      groupInstances: "Збірки",
      groupNavigation: "Розділи",
    },
    splash: {
      init: "Завантаження конфігурації",
      loadingJava: "Пошук середовищ Java",
      loadingInstances: "Читання збірок",
      ready: "Готово",
    },
    import: {
      addByUrl: "За посиланням",
      urlTitle: "Додати за посиланням",
      urlHint: "Вставте посилання на репозиторій чи реліз GitHub, проєкт Modrinth або прямий URL на .jar, .zip чи .mrpack",
      inspect: "Перевірити",
      cursePackWarning: "Із ZIP CurseForge буде розпаковано лише overrides. Моди з manifest.json потрібно завантажити окремо.",
      dropTitle: "Відпустіть файли для додавання",
      dropTarget: "До збірки",
      dropModpackOnly: "Перетягніть .mrpack для створення нової збірки",
      importedNotice: "Додано файлів",
      dropHintInline: "Перетягніть .jar, .zip або .mrpack у вікно",
      reviewTitle: "Імпорт файлів та збірок",
      modeNewInstance: "Створити збірку",
      modeIntoInstance: "До існуючої збірки",
      detectedModpack: "Збірка",
      detectedMods: "Моди",
      detectedShader: "Шейдерпак",
      detectedResourcepack: "Ресурспак",
      contentsPreview: "Вміст архіву",
      configsShort: "конфігів",
      confirmImport: "Імпортувати",
      chooseFiles: "Обрати файли",
    },
    updater: {
      sectionTitle: "Оновлення Slate",
      currentVersion: "Поточна версія",
      checkUpdates: "Перевірити оновлення",
      checking: "Перевірка",
      upToDate: "Встановлено останню версію",
      available: "Доступна версія",
      installUpdate: "Оновити зараз",
      downloading: "Завантаження оновлення",
      viewRelease: "Список змін",
    },
  },

  de: {
    languageName: "Deutsch",
    nav: {
      workspace: "Bereich",
      instances: "Instanzen",
      browse: "Mod-Katalog",
      coop: "Mehrspieler",
      accounts: "Konten",
      console: "Konsole",
      settings: "Einstellungen",
      pinnedInstances: "Schnellstart",
      searchShortcut: "Suchen",
    },
    common: {
      search: "Suchen",
      cancel: "Abbrechen",
      save: "Speichern",
      saved: "Gespeichert",
      create: "Erstellen",
      delete: "Löschen",
      duplicate: "Duplizieren",
      close: "Schließen",
      openFolder: "Ordner",
      refresh: "Aktualisieren",
      install: "Installieren",
      installing: "Installiert",
      installed: "Installiert",
      copy: "Kopieren",
      copied: "Kopiert",
      loading: "Lädt",
      noResults: "Keine Ergebnisse",
      allVersions: "Alle Versionen",
      allLoaders: "Alle Loader",
      stable: "stabil",
      offline: "Offline",
      microsoft: "Microsoft",
      running: "Läuft",
      preparing: "Vorbereitung",
      idle: "Bereit",
      active: "Aktiv",
      use: "Auswählen",
      mb: "MB",
      gb: "GB",
      threads: "Threads",
      files: "Dateien",
    },
    instances: {
      title: "Instanzen",
      newInstance: "Neue Instanz",
      play: "Spielen",
      stop: "Stoppen",
      configure: "Optionen",
      allInstances: "Alle Instanzen",
      installedContent: "Installierte Inhalte",
      noInstancesTitle: "Noch keine Instanzen",
      noInstancesHint: "Erstelle dein erstes Profil mit Minecraft-Version und Mod-Loader",
      noModsHint: "Keine Mods in dieser Instanz installiert",
      browseModsForInstance: "Katalog öffnen",
      modsCount: "Mods",
      memory: "Speicher",
      javaRuntime: "Java",
      playtime: "Spielzeit",
      lastPlayed: "Zuletzt gespielt",
      neverPlayed: "Noch nicht gestartet",
      autoJava: "Automatisch",
      downloadJava: "Herunterladen",
      createModalTitle: "Neue Instanz",
      nameLabel: "Name",
      namePlaceholder: "Survival 1.21",
      mcVersionLabel: "Minecraft-Version",
      includeSnapshots: "Snapshots",
      loaderLabel: "Mod-Loader",
      loaderVersionLabel: "Loader-Version",
      memoryLabel: "Zugewiesener Speicher",
      editModalTitle: "Instanz-Optionen",
      jvmArgsLabel: "JVM-Argumente",
      resolutionLabel: "Fensterauflösung",
      customJavaLabel: "Java-Laufzeit",
      deleteConfirm: "Instanz und alle zugehörigen Dateien löschen",
      contentMods: "Mods",
      contentPacks: "Ressourcenpakete",
      contentShaders: "Shader",
      modFilesDir: "Mods-Ordner",
      accentColorLabel: "Akzentfarbe",
      iconLabel: "Instanz-Symbol",
      chooseIcon: "Bild wählen",
      resetIcon: "Zurücksetzen",
      notesLabel: "Notiz",
      notesPlaceholder: "Kurze Beschreibung",
      importFile: "Datei importieren",
    },
    browse: {
      title: "Mod-Katalog",
      targetInstance: "Instanz",
      noTargetInstance: "Zuerst eine Instanz erstellen",
      sourceModrinth: "Modrinth",
      sourceGithub: "GitHub",
      sourceCurseForge: "CurseForge",
      kindMod: "Mods",
      kindResourcepack: "Ressourcenpakete",
      kindShader: "Shader",
      kindModpack: "Modpacks",
      sortRelevance: "Relevanz",
      sortDownloads: "Downloads",
      sortUpdated: "Aktualisiert",
      sortNewest: "Neu",
      filterByInstance: "Nach Instanz filtern",
      curseforgeKeyMissingTitle: "CurseForge API-Schlüssel erforderlich",
      curseforgeKeyMissingBody: "CurseForge benötigt einen kostenlosen Entwickler-Schlüssel. Hinterlege ihn in den Einstellungen oder nutze Modrinth ohne Schlüssel.",
      openSettings: "Einstellungen öffnen",
      downloadsLabel: "Downloads",
      versionsTitle: "Verfügbare Versionen",
      dependenciesNotice: "Erforderliche Abhängigkeiten werden automatisch installiert",
      installAsInstance: "Paket installieren",
      openWebsite: "Projektseite",
      modInstalledNotice: "In Instanz installiert",
      modpackInstalledNotice: "Modpack als neue Instanz installiert",
    },
    accounts: {
      title: "Konten",
      activeAccount: "Aktives Profil",
      noAccountTitle: "Kein Konto ausgewählt",
      noAccountHint: "Füge einen Offline-Namen zum sofortigen Start hinzu oder melde dich bei Microsoft an",
      offlineSection: "Offline-Konto",
      offlineHint: "Sofort starten ohne Microsoft-Login. Erzeugt eine Standard-Offline-UUID.",
      usernamePlaceholder: "Spielername",
      addOffline: "Profil hinzufügen",
      microsoftSection: "Microsoft-Konto",
      microsoftHint: "Direkte Anmeldung über ein offizielles Microsoft-Fenster in Slate ohne fremde Launcher.",
      signInMicrosoft: "Mit Microsoft anmelden",
      deviceCodeStep: "Öffne die Seite und gib diesen Code ein",
      openLink: "microsoft.com/link öffnen",
      waitingApproval: "Warte auf Bestätigung im Browser",
      savedAccounts: "Gespeicherte Profile",
      uuidLabel: "UUID",
      skinSection: "Skin & Umhang",
      skinAppliedHint: "Wird automatisch im Spiel über den lokalen Skin-Server oder Microsoft angewendet.",
      uploadSkinPng: "Skin-PNG wählen",
      fetchByNick: "Skin per Minecraft-Name laden",
      nickSkinPlaceholder: "z. B. Notch",
      applyNickSkin: "Übernehmen",
      modelLabel: "Armmodell",
      modelClassic: "Classic (Steve)",
      modelSlim: "Slim (Alex)",
      capeLabel: "Umhang",
      uploadCapePng: "Umhang-PNG wählen",
      resetSkin: "Zurücksetzen",
      frontView: "Vorne",
      backView: "Hinten",
    },
    coop: {
      title: "Mehrspieler",
      subtitle: "Direktes verschlüsseltes P2P über iroh — ohne Hamachi, Radmin VPN oder Portweiterleitung",
      hostTitle: "Raum erstellen",
      hostHint: "Öffne deine Welt für LAN in Minecraft oder gib einen lokalen Port an.",
      joinTitle: "Freund beitreten",
      joinHint: "Einladungscode einfügen — die Welt erscheint automatisch in den Minecraft-LAN-Welten.",
      portLabel: "Lokaler Minecraft-Port",
      roomNameLabel: "Raumname",
      roomNamePlaceholder: "Unsere Welt 1.20.1",
      startHost: "Raum öffnen",
      stopSession: "Sitzung beenden",
      inviteCodeLabel: "Einladungscode",
      invitePlaceholder: "SLATE-... Code einfügen",
      connect: "Verbinden",
      connecting: "Verbinde",
      detectedLan: "Offene LAN-Welt erkannt auf Port",
      usePort: "Übernehmen",
      activeHost: "Raum aktiv",
      activeGuest: "Mit Raum verbunden",
      directAddress: "Direktverbindungsadresse",
      lanBroadcastActive: "LAN-Broadcast aktiv — Welt erscheint im Mehrspieler-Menü",
      peersLabel: "Teilnehmer",
      streamsLabel: "Streams",
      trafficLabel: "Daten",
      offlineTip: "Für Offline-Konten auf dem Host die Mod LAN Server Properties (online-mode=false) installieren.",
      howItWorks1: "1. Welt starten und in Minecraft „Im LAN öffnen“ klicken",
      howItWorks2: "2. Port wird erkannt — auf „Raum öffnen“ klicken",
      howItWorks3: "3. Code an Freunde senden — kein VPN nötig",
    },
    console: {
      title: "Konsole",
      clear: "Leeren",
      copyAll: "Log kopieren",
      autoScroll: "Auto-Scroll",
      filterPlaceholder: "Zeilen filtern",
      emptyState: "Spielausgaben erscheinen hier nach dem Start von Minecraft",
      levelAll: "Alle",
      pidLabel: "PID",
      exitCodeLabel: "Exit-Code",
    },
    settings: {
      title: "Einstellungen",
      languageSection: "Sprache",
      languageLabel: "Oberflächensprache",
      languageHint: "Wird sofort ohne Neustart übernommen",
      javaSection: "Java & Speicher",
      detectedRuntimes: "Erkannte Java-Versionen",
      noJavaFound: "Keine Java-Installation gefunden",
      downloadTemurin: "Temurin laden",
      defaultMemoryLabel: "Standard-Speicher",
      systemMemoryNote: "Systemspeicher",
      defaultJvmLabel: "Standard-JVM-Argumente",
      downloadsSection: "Downloads & Speicherort",
      concurrencyLabel: "Parallele Download-Threads",
      concurrencyHint: "Mehr Threads beschleunigen das Laden von Assets und Bibliotheken",
      dataDirLabel: "Slate-Datenverzeichnis",
      dotMinecraftLabel: "System-.minecraft-Ordner",
      servicesSection: "Dienste & API-Schlüssel",
      curseforgeKeyLabel: "CurseForge API-Schlüssel",
      curseforgeKeyHint: "Nur für CurseForge-Suche und Downloads benötigt",
      curseforgeGetKey: "Schlüssel anfordern",
      microsoftClientIdLabel: "Microsoft Azure Client-ID",
      microsoftClientIdHint: "Optional. Standardmäßig nutzt Slate die direkte Microsoft-Anmeldung ohne fremde IDs.",
    },
    palette: {
      placeholder: "Zu Instanz, Bereich oder Aktion springen",
      groupActions: "Aktionen",
      groupInstances: "Instanzen",
      groupNavigation: "Navigation",
    },
    splash: {
      init: "Konfiguration laden",
      loadingJava: "Java-Versionen suchen",
      loadingInstances: "Instanzen lesen",
      ready: "Bereit",
    },
    import: {
      addByUrl: "Per Link",
      urlTitle: "Per Link hinzufügen",
      urlHint: "GitHub-Repository oder Release-Link, Modrinth-Link oder direkte .jar/.zip/.mrpack-URL einfügen",
      inspect: "Prüfen",
      cursePackWarning: "Aus CurseForge-ZIPs wird nur overrides entpackt. Mods aus manifest.json bitte separat laden.",
      dropTitle: "Dateien zum Hinzufügen loslassen",
      dropTarget: "In Instanz",
      dropModpackOnly: ".mrpack ablegen, um eine neue Instanz zu erstellen",
      importedNotice: "Importierte Dateien",
      dropHintInline: ".jar, .zip oder .mrpack ins Fenster ziehen",
      reviewTitle: "Dateien & Modpacks importieren",
      modeNewInstance: "Neue Instanz",
      modeIntoInstance: "In Instanz einfügen",
      detectedModpack: "Modpack",
      detectedMods: "Mods",
      detectedShader: "Shader",
      detectedResourcepack: "Ressourcenpaket",
      contentsPreview: "Archivinhalt",
      configsShort: "Konfigs",
      confirmImport: "Importieren",
      chooseFiles: "Dateien wählen",
    },
    updater: {
      sectionTitle: "Slate-Updates",
      currentVersion: "Aktuelle Version",
      checkUpdates: "Auf Updates prüfen",
      checking: "Prüfung",
      upToDate: "Aktuell",
      available: "Update verfügbar",
      installUpdate: "Jetzt aktualisieren",
      downloading: "Update wird geladen",
      viewRelease: "Release-Hinweise",
    },
  },
};
