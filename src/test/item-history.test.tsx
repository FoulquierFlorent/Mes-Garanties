import { act,cleanup,fireEvent,render,screen } from "@testing-library/react";
import { afterEach,describe,expect,it,vi } from "vitest";
import { ItemHistoryPanel,type ItemHistoryGateway } from "@/components/ItemHistoryPanel";
import { projectHistoryPage } from "@/lib/item-history";
const row={item_id:"a",revision:1,actor_id:"u",changed_at:"2026-12-13T10:00:00Z",changes:[{key:"price",before:10,after:20},{key:"order_number",before:"PRIVATE",after:"PRIVATE2"},{key:"document_attached",documentId:"secret-id",filename:"SECRET.pdf"}]};
const gateway=(rows:unknown=[row],complete=true)=>({list:vi.fn<ItemHistoryGateway["list"]>().mockResolvedValue({rows,complete})});
describe("read-only item history",()=>{
  afterEach(cleanup);
  it("orders revisions and excludes private values from the display projection",()=>{
    const page=projectHistoryPage([row,{...row,revision:2,changes:[{key:"constructor",before:{legacyYears:1},after:{mode:"lifetime",startDate:"2026-01-01"}}]}],"a",true);
    expect(page.events.map(e=>e.revision)).toEqual([2,1]);
    expect(JSON.stringify(page)).not.toMatch(/PRIVATE|secret-id|SECRET.pdf/);
    expect(page.events[0]?.changes[0]?.after).toBe("À vie déclarée");
  });
  it("rejects foreign item IDs, duplicate revisions and malformed rows",()=>{
    expect(()=>projectHistoryPage([row],"b",true)).toThrow();
    expect(()=>projectHistoryPage([row,row],"a",true)).toThrow();
    expect(()=>projectHistoryPage([{...row,changed_at:"invalid"}],"a",true)).toThrow();
  });
  it("uses safe event labels for repairs and trash without copying arbitrary contents",()=>{
    const page=projectHistoryPage([{...row,changes:[{key:"repair_edited",secret:"PRIVATE"},{key:"item_restored"},{key:"unknown-secret",before:"PRIVATE"}]}],"a",true);
    expect(page.events[0]?.changes.map(c=>c.label)).toEqual(["Réparation modifiée","Objet restauré","Autre modification"]);
    expect(JSON.stringify(page)).not.toContain("PRIVATE");
  });
  it("renders authenticated member label and changes, no edit or deletion actions",async()=>{
    render(<ItemHistoryPanel itemId="a" scopeKey="s" gateway={gateway()} actorNames={{u:"Membre A"}}/>);
    await screen.findByText("Membre A");
    expect(screen.getByText("Prix d’achat")).toBeTruthy();
    expect(screen.getByText(/Avant :.*10.*Après :.*20/)).toBeTruthy();
    expect(screen.queryByText(/PRIVATE|SECRET/)).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
  it("distinguishes partial history from complete empty results",async()=>{
    const api=gateway([],false);
    render(<ItemHistoryPanel itemId="a" scopeKey="s" gateway={api} actorNames={{}}/>);
    await screen.findByText("Aucun événement dans les résultats chargés.");
    expect(screen.getByRole("alert")).toBeTruthy();
    api.list.mockResolvedValue({rows:[],complete:true});
    fireEvent.click(screen.getByRole("button",{name:"Actualiser"}));
    await screen.findByText("Aucune modification enregistrée dans cet historique.");
  });
  it("does not display a late result after changing account scope",async()=>{
    let finish!:(v:{rows:unknown;complete:boolean})=>void;
    const old=gateway();old.list.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    const {rerender}=render(<ItemHistoryPanel itemId="a" scopeKey="old" gateway={old} actorNames={{u:"Membre A"}}/>);
    const signal=old.list.mock.calls[0]![1];
    rerender(<ItemHistoryPanel itemId="a" scopeKey="new" gateway={gateway([])} actorNames={{}}/>);
    expect(signal.aborted).toBe(true);
    await screen.findByText("Aucune modification enregistrée dans cet historique.");
    await act(async()=>finish({rows:[row],complete:true}));
    expect(screen.queryByText("Membre A")).toBeNull();
  });
});
