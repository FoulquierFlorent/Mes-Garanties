import { act,cleanup,fireEvent,render,screen } from "@testing-library/react";
import { afterEach,describe,expect,it,vi } from "vitest";
import { ObjectDuplicateCheck } from "@/components/ObjectDuplicateCheck";
import type { DuplicateObject } from "@/lib/duplicate-detection";
import type { DuplicateCheckResult } from "@/lib/duplicate-access";
const draft:DuplicateObject={scope:{kind:"personal",id:"user1"},name:"Téléviseur"};
const sample:DuplicateCheckResult={matches:[{id:"old",name:"TV existante",strength:"possible",reasons:["Même nom"]}],examined:10,complete:true};
describe("read-only duplicate check",()=>{
  afterEach(cleanup);
  const search=()=>fireEvent.click(screen.getByRole("button",{name:"Rechercher des objets similaires"}));
  it("runs only by explicit action and displays a suggestion without write actions",async()=>{
    const load=vi.fn(async()=>sample);
    render(<ObjectDuplicateCheck draft={draft} scopeKey="s" load={load}/>);
    expect(load).not.toHaveBeenCalled();
    search();await screen.findByText("TV existante");
    expect(screen.getByText(/Doublon possible/)).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
  it("clears a stale result on draft or scope change",async()=>{
    let finish!:(v:DuplicateCheckResult)=>void;
    const load=vi.fn((_draft:DuplicateObject,_signal:AbortSignal)=>new Promise<DuplicateCheckResult>(resolve=>{finish=resolve;}));
    const {rerender}=render(<ObjectDuplicateCheck draft={draft} scopeKey="s" load={load}/>);
    search();
    const s=load.mock.calls[0]![1];
    rerender(<ObjectDuplicateCheck draft={{...draft,name:"Cafetière"}} scopeKey="s" load={load}/>);
    expect(s.aborted).toBe(true);
    await act(async()=>finish(sample));
    expect(screen.queryByText("TV existante")).toBeNull();
  });
  it("reports partial searches and errors without claiming no duplicates exist",async()=>{
    const load=vi.fn<()=>Promise<DuplicateCheckResult>>().mockResolvedValueOnce({matches:[],examined:200,complete:false}).mockRejectedValueOnce(Error("offline"));
    render(<ObjectDuplicateCheck draft={draft} scopeKey="s" load={load}/>);
    search();await screen.findByText(/Recherche partielle/);
    expect(screen.getByText(/parmi les fiches examinées/)).toBeTruthy();
    search();await screen.findByRole("alert");
    expect(screen.queryByText(/Aucune ressemblance/)).toBeNull();
  });
});
