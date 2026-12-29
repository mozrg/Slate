import React from "react";
import { test, expect } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GuestPack, HostPack } from "../src/components/RoomPack";
import type { PackOffer, PackTransfer } from "../src/packTransfer";
import type { Instance } from "../src/types";

const offer:PackOffer = {
  revision:"rev", name:"Private world", mc:"1.21", loader:"fabric", bytes:2097152,
  files:3,mods:1,resources:1,shaders:0,settings:true,limit:0
};
const transfer:PackTransfer = {job:undefined,progress:undefined, start:async()=>{},stop:async()=>{}};
test("an offer is available without a local instance and warns about scripts",()=>{
  const html=renderToStaticMarkup(<GuestPack roomKey="room" offer={offer} transfer={transfer}/>);
  expect(html).toContain("Скачать сборку");
  expect(html).toContain("Настройки и скрипты");
  expect(html).toContain("2.0 MB");
  expect(html).not.toContain("Modrinth");
  expect(renderToStaticMarkup(<GuestPack roomKey="room" transfer={transfer}/>)).toBe("");
});
test("progress controls follow the current room and revision",()=>{
  const running:PackTransfer={...transfer,job:{phase:"running",key:"room",revision:"rev"},
    progress:{key:"room",done:1048576,total:2097152,speed:524288,file:"mods/private.jar"}};
  const html=renderToStaticMarkup(<GuestPack roomKey="room" offer={offer} transfer={running}/>);
  for(const s of ["Пауза","Отменить","mods/private.jar","Осталось 2 с"]) expect(html).toContain(s);
  expect(renderToStaticMarkup(<GuestPack roomKey="elsewhere" offer={offer} transfer={running}/>)).not.toContain("private.jar");
  const paused:PackTransfer={...running,job:{phase:"paused",key:"room",revision:"rev"}};
  expect(renderToStaticMarkup(<GuestPack roomKey="room" offer={offer} transfer={paused}/>)).toContain("Продолжить");
});
test("sharing is opt-in and can be stopped",()=>{
  const instance={id:"test",name:"Test"} as Instance;
  expect(renderToStaticMarkup(<HostPack roomKey="room" instance={instance}/>)).toContain("Поделиться сборкой");
  expect(renderToStaticMarkup(<HostPack roomKey="room" instance={instance} offer={offer}/>)).toContain("Остановить");
  expect(renderToStaticMarkup(<HostPack roomKey="room" offer={offer}/>)).toContain("Остановить");
});
