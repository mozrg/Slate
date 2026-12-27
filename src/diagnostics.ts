export function cleanLog(log: string) {
  return log
    .replace(/(?:authorization|x-api-key|cookie|(?:access|refresh|client|id|auth|session)[_-]?token|api[_-]?key|password|--session\b|sessionid|userProperties|["']?token["']?\s*[:=]|bearer\s+|XBL3\.0 x=|[?&](?:code|sig|key)=).*$/gim, "[скрыто]")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bSLATE-[\w=-]+|[\w+/=-]{48,}/g,"[скрыто]");
}

export function diagnosis(log: string) {
  if (/UnsupportedClassVersionError|unsupported class file major|requires Java |class file version .*recognizes/i.test(log))
    return "Версия Java не подходит. Выберите Java, которую требует Minecraft или мод, в настройках сборки.";
  if (/OutOfMemoryError|could not reserve enough space|insufficient memory|native memory allocation/i.test(log))
    return /reserve enough|native memory|insufficient memory/i.test(log)
      ? "Системе не хватает памяти. Закройте лишние программы или уменьшите объём памяти для игры."
      : "Игре не хватило памяти. Увеличьте лимит ОЗУ в настройках сборки.";
  if (/missing (?:mandatory |required )?dependenc|requires .*missing|requires .*not installed|NoClassDefFoundError|ModResolutionException/i.test(log))
    return "Возможно, отсутствует библиотека или не совпадают версии модов. Проверьте строки requires и missing в логе.";
  if (/incompatible mods|incompatible mod set|MixinApplyError|MixinTransformerError/i.test(log))
    return "Возможен конфликт модов. Проверьте совместимость последних установленных модов с загрузчиком.";
  return "Причину определить не удалось. Проверьте последние строки ERROR и отчёт в папке crash-reports.";
}
