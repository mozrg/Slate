import type { LanguageCode } from "../types";

type Section = { title: string; lines: string[] };

export const helpSections: Record<LanguageCode, Section[]> = {
  ru: [
    { title: "Как создать и открыть сеть", lines: [
      "Во вкладке «Играть» выберите «Создать сеть», укажите название и сборку. Порт и другие настройки — в разделе «Дополнительно».",
      "Скопируйте приглашение SLATE-… и отправьте другу лично. Он вставляет код во вкладке «Играть» и нажимает «Подключиться».",
      "Запустите сборку этой сети и откройте мир: Esc → Открыть для сети. Порт подставится сам, иначе введите его вручную во вкладке «Сети».",
      "Друг нажимает «Зайти на сервер». После перезапуска мира код остаётся прежним.",
      "Переключатель «В сети» рядом с профилем подключает сразу все ваши сети. Выключите его, чтобы уйти из всех.",
      "Чат работает и без хозяина, пока Slate открыт у участников. Для игры хозяин и мир должны быть в сети.",
    ] },
    { title: "Раздача с вашего компьютера", lines: [
      "Это значит, что участники сети скачивают сборку прямо с вашего компьютера. Отдельного сервера нет.",
      "Передаются моды, ресурспаки и шейдеры. Миры и личные настройки игры не передаются. Конфиги и скрипты передаются, только если вы это включите.",
      "Пока друг качает, занят ваш интернет на отдачу. Скорость можно ограничить в окне «Поделиться сборкой».",
      "Slate делает временную копию раздаваемых файлов, поэтому нужно свободное место на диске.",
      "Скачивание идёт, только пока вы в сети. После изменения модов нажмите «Обновить раздачу».",
      "Скачать может любой, кто вошёл в сеть по коду. Для защиты включите «Подтверждать вход игроков».",
    ] },
  ],
  en: [
    { title: "How to create and open a network", lines: [
      "In Play, choose Create network, enter a name and an instance. The port and other settings are under More options.",
      "Send the SLATE-… invitation to your friend privately. They paste it in Play and click Connect.",
      "Launch the network’s instance and open the world: Esc → Open to LAN. The port is detected, or enter it in Networks.",
      "Your friend clicks Join server. The code stays the same after you reopen the world.",
      "The Online switch next to your profile connects all your networks at once. Turn it off to leave them all.",
      "Chat works without the host while members keep Slate open. Playing requires the host and world online.",
    ] },
    { title: "Sharing from your computer", lines: [
      "Members download the instance directly from your computer. There is no separate server.",
      "Mods, resource packs and shaders are sent. Worlds and personal game options are not. Configs and scripts are sent only if you enable it.",
      "Downloads use your upload bandwidth. You can limit the speed in the Share instance window.",
      "Slate makes a temporary copy of the shared files, so you need free disk space.",
      "Downloads work only while you are online. After changing mods, click Update shared files.",
      "Anyone who joined with the code can download. Turn on player approval to control this.",
    ] },
  ],
  uk: [
    { title: "Як створити й відкрити мережу", lines: [
      "На вкладці «Грати» виберіть «Створити мережу», вкажіть назву та збірку. Порт та інші налаштування — у розділі «Додатково».",
      "Надішліть запрошення SLATE-… другу приватно. Він вставляє код на вкладці «Грати» й підключається.",
      "Запустіть збірку цієї мережі та відкрийте світ для мережі. Порт підставиться сам, інакше введіть його на вкладці «Мережі».",
      "Друг натискає «Увійти на сервер». Після перезапуску світу код не змінюється.",
      "Перемикач «У мережі» біля профілю підключає всі ваші мережі одразу. Вимкніть його, щоб вийти з усіх.",
      "Чат працює без хазяїна, поки в учасників відкритий Slate. Для гри хазяїн і світ мають бути в мережі.",
    ] },
    { title: "Роздача з вашого комп’ютера", lines: [
      "Учасники мережі завантажують збірку прямо з вашого комп’ютера. Окремого сервера немає.",
      "Передаються моди, ресурспаки та шейдери. Світи й особисті налаштування гри не передаються. Конфіги та скрипти — лише якщо ви це ввімкнете.",
      "Поки друг завантажує, зайнятий ваш канал віддачі. Швидкість можна обмежити у вікні «Поділитися збіркою».",
      "Slate робить тимчасову копію файлів, тому потрібне вільне місце на диску.",
      "Завантаження йде, лише поки ви в мережі. Після зміни модів натисніть «Оновити роздачу».",
      "Завантажити може кожен, хто увійшов за кодом. Для захисту ввімкніть підтвердження гравців.",
    ] },
  ],
  de: [
    { title: "Netzwerk erstellen und öffnen", lines: [
      "Unter „Spielen“ „Netzwerk erstellen“ wählen, Namen und Instanz angeben. Port und Weiteres stehen unter „Mehr Optionen“.",
      "Sende die SLATE-… Einladung privat. Dein Freund fügt sie unter „Spielen“ ein und verbindet sich.",
      "Starte die Instanz des Netzwerks und öffne die Welt im LAN. Der Port wird erkannt, sonst unter „Netzwerke“ eingeben.",
      "Dein Freund klickt auf „Server beitreten“. Der Code bleibt auch nach einem Neustart der Welt gültig.",
      "Der Schalter „Online“ neben dem Profil verbindet alle Netzwerke zugleich. Ausschalten trennt alle.",
      "Der Chat funktioniert ohne Host, solange Slate offen ist. Zum Spielen müssen Host und Welt online sein.",
    ] },
    { title: "Freigabe von deinem Computer", lines: [
      "Mitglieder laden die Instanz direkt von deinem Computer. Es gibt keinen eigenen Server.",
      "Übertragen werden Mods, Ressourcenpakete und Shader. Welten und persönliche Spieloptionen nicht. Konfiguration und Skripte nur, wenn du es aktivierst.",
      "Downloads nutzen deine Upload-Bandbreite. Das Tempo lässt sich beim Teilen begrenzen.",
      "Slate legt eine temporäre Kopie der Dateien an, dafür braucht es freien Speicherplatz.",
      "Downloads laufen nur, solange du online bist. Nach Mod-Änderungen „Freigabe aktualisieren“ klicken.",
      "Jeder, der mit dem Code beigetreten ist, kann laden. Mit der Spielerbestätigung kontrollierst du das.",
    ] },
  ],
};
