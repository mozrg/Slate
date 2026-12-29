import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "./api";
import type { Instance } from "./types";

export type PackOffer = {
  revision:string; name:string; mc:string; loader:string; version?:string;
  bytes:number; files:number; mods:number; resources:number; shaders:number;
  settings:boolean; limit:number;
};
type Progress = {key:string; done:number; total:number; speed:number; file:string};
type Job = {key:string; revision:string; phase:"running"|"paused"|"failed"|"installed"; error?:string; id?:string};

export const publishPack = (key:string, instanceId:string|null, settings=false, limit=0) =>
  invoke<void>("share_pack",{key,instanceId,settings,limit});

// Owned by App so changing tabs does not interrupt the download.
export function usePackTransfer(installed:(instance:Instance)=>Promise<void>) {
  const [job, setJob] = useState<Job>();
  const [progress, show] = useState<Progress>();
  const active = useRef(false);
  const cancel = useRef(false);
  useEffect(()=>{
    if (!isTauri()) return;
    const off=listen<Progress>("pack-progress", ({payload}) => {if(active.current) show(payload)});
    return ()=>{void off.then(f=>f()).catch(()=>{})};
  },[]);
  async function start(key:string, offer:PackOffer) {
    if (active.current) return;
    active.current=true;
    cancel.current=false;
    const revision=offer.revision;
    setJob({key,revision,phase:"running"});
    show(undefined);
    try {
      const result=await invoke<Instance|null>("download_pack",{key,revision});
      if (result) {
        setJob({key,revision,phase:"installed",id:result.id});
        await installed(result);
      } else setJob(cancel.current ? undefined : {key,revision,phase:"paused"});
    } catch (e) {
      setJob({key,revision,phase:"failed",error:String(e)});
    } finally {active.current=false}
  }
  async function stop(discard:boolean) {
    if(!job)return;
    cancel.current=discard;
    try {
      await invoke("stop_pack",{key:job.key,cancel:discard});
      if (!active.current && discard) {setJob(undefined);show(undefined)}
    } catch(e) {setJob({...job,error:String(e)})}
  }
  return {job,progress,start,stop};
}
export type PackTransfer = ReturnType<typeof usePackTransfer>;
