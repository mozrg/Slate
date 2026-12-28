import { translators } from "./translate";
export function cleanLog(log: string, tr = translators.ru) {
  return log
    .replace(/(?:authorization|x-api-key|cookie|(?:access|refresh|client|id|auth|session)[_-]?token|api[_-]?key|password|--session\b|sessionid|userProperties|["']?token["']?\s*[:=]|bearer\s+|XBL3\.0 x=|[?&](?:code|sig|key)=).*$/gim, tr("[скрыто]"))
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bSLATE-[\w=-]+|[\w+/=-]{48,}/g,tr("[скрыто]"));
}

/** The line that most likely names the reason, without the log prefix. */
export function cause(log: string, tr = translators.ru) {
  const lines = log.split("\n");
  const hit = [...lines].reverse().find(l => /Caused by:/.test(l))
    ?? lines.find(l => /Exception in thread|Could not find or load main class|[\w.]+(?:Exception|Error):/.test(l));
  return hit ? cleanLog(hit.trim(), tr).slice(0, 300) : null;
}

export function repair(log:string){
  if (/Could not find or load main class|ClassNotFoundException:\s*net\.minecraft\.client\.main\.Main\b/i.test(log)) return "files"
  if(/OutOfMemoryError: (?:Java heap space|GC overhead limit exceeded)/i.test(log))return "heap"
  if(/missing (?:mandatory |required )?dependenc|requires [^\n]*(?:missing|not installed)/i.test(log))return "dependencies"
  return null
}

export function diagnosis(log: string, tr = translators.ru) {
  const missing=log.split("\n").find(l=>/requires .*(?:missing|not installed)|missing (?:mandatory |required )?dependenc/i.test(l))
  if(missing)return tr("Не хватает зависимости. ")+cleanLog(missing.trim(), tr).slice(0,240)
  const java=/class file version (\d+)\.\d+.*recognizes class file versions up to (\d+)/i.exec(log)
  if(java)return tr("Нужна Java ")+(Number(java[1])-44)+tr(" или новее. Используется Java ")+(Number(java[2])-44)+"."
  if(repair(log)==="heap")return tr("Исчерпан лимит памяти Java для игры.")

  if (/ResolutionException|export package .* to module/i.test(log))
    return tr("Два файла содержат одни и те же классы. Проверьте дубли модов или найдите виновника кнопкой ниже.");
  if (/Could not find or load main class/i.test(log))
    return tr("Неверная команда запуска. Уберите свои аргументы JVM и проверьте файлы игры; если не поможет, это ошибка лаунчера.");
  if (/Pixel format not accelerated|GLFW error|OpenGL.*not supported|EXCEPTION_ACCESS_VIOLATION.*(?:nvoglv|atio|ig\w+icd)/i.test(log))
    return tr("Похоже на проблему с видеодрайвером. Обновите драйвер видеокарты.");
  if (/UnsupportedClassVersionError|unsupported class file major|requires Java |class file version .*recognizes/i.test(log))
    return tr("Версия Java не подходит. Выберите Java, которую требует Minecraft или мод, в настройках сборки.");
  if (/OutOfMemoryError|could not reserve enough space|insufficient memory|native memory allocation/i.test(log))
    return /reserve enough|native memory|insufficient memory/i.test(log)
      ? tr("Системе не хватает памяти. Закройте лишние программы или уменьшите объём памяти для игры.")
      : tr("Игре не хватило памяти. Увеличьте лимит ОЗУ в настройках сборки.");
  if (/missing (?:mandatory |required )?dependenc|requires .*missing|requires .*not installed|NoClassDefFoundError|ModResolutionException/i.test(log))
    return tr("Возможно, отсутствует библиотека или не совпадают версии модов. Проверьте строки requires и missing в логе.");
  if (/incompatible mods|incompatible mod set|MixinApplyError|MixinTransformerError/i.test(log))
    return tr("Возможен конфликт модов. Проверьте совместимость последних установленных модов с загрузчиком.");
  return tr("Причину определить не удалось. Проверьте последние строки ERROR и отчёт в папке crash-reports.");
}
