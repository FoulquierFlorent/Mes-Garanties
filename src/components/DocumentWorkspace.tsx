import {useState} from "react";
import {Button} from "@/components/ui/button";
import {IndependentLibraryPanel} from "./IndependentLibraryPanel";
import {OriginalImportPanel,type OriginalImportGateway,type ImportTarget} from "./OriginalImportPanel";
import {UploadReviewPanel} from "./UploadReviewPanel";
import {DocumentTrashPanel,type TrashGateway} from "./DocumentTrashPanel";
import type {IndependentLibraryGateway} from "@/lib/independent-library";
import type {UploadReviewGateway} from "@/lib/upload-review";
export type DocumentWorkspaceGateways={
  library:IndependentLibraryGateway;importOriginal:OriginalImportGateway;
  review:UploadReviewGateway;trash:TrashGateway;
};
type Props={scopeKey:string;householdId:string|null;target:ImportTarget|null;gateways:DocumentWorkspaceGateways};
const tabs=[["library","Bibliothèque"],["import","Importer"],["review","Imports en attente"],["trash","Corbeille"]] as const;
type Tab=typeof tabs[number][0];
/** All gateways must be bound to the same verified scope. No lab dependency
 * or remote client is imported here. This candidate is not a live route. */
export function DocumentWorkspace(props:Props){
  const key=JSON.stringify([props.scopeKey,props.householdId,props.target?.id??null,props.target?.revision??null]);
  return <WorkspaceSession key={key} {...props}/>;
}
function WorkspaceSession({scopeKey,householdId,target,gateways}:Props){
  const [tab,setTab]=useState<Tab>("library");
  const [libraryVersion,setLibraryVersion]=useState(0);
  return <section aria-label="Espace des justificatifs" className="space-y-4">
    <div><h1 className="text-xl font-semibold">Mes justificatifs</h1><p className="text-sm text-muted-foreground">{householdId===null?"Espace personnel":"Espace du foyer"} — les droits sont vérifiés pour chaque opération.</p></div>
    <nav aria-label="Navigation des justificatifs" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {tabs.map(([value,label])=><Button type="button" key={value} variant={tab===value?"default":"outline"} aria-pressed={tab===value} className="h-auto min-h-11 whitespace-normal" onClick={()=>setTab(value)}>{label}</Button>)}
    </nav>
    {tab==="library"&&<IndependentLibraryPanel key={libraryVersion} scopeKey={scopeKey} householdId={householdId} gateway={gateways.library}/>}
    {/* Keep this form mounted across tabs so its immutable reservation survives.
        A scope change or leaving this workspace still clears it. */}
    <div hidden={tab!=="import"}>
      <OriginalImportPanel scopeKey={scopeKey} householdId={householdId} target={target} gateway={gateways.importOriginal} onPublished={()=>setLibraryVersion(n=>n+1)}/>
    </div>
    {tab==="review"&&<UploadReviewPanel scopeKey={scopeKey} householdId={householdId} gateway={gateways.review}/>}
    {tab==="trash"&&<DocumentTrashPanel sessionKey={scopeKey} gateway={gateways.trash}/>}
    <p className="text-xs text-muted-foreground">Changer d’onglet conserve le formulaire d’import tant que cet espace reste ouvert. Quitter cet espace ou changer de compte peut interrompre une opération ; vérifiez ensuite l’état enregistré. Aucune suppression définitive dans ce parcours.</p>
  </section>;
}
