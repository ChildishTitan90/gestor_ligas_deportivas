import {notFound} from 'next/navigation';
import {ManagementShell} from '@/components/layout/management-shell';
import {isImportDesignPreview,IMPORT_DESIGN_PREVIEW_PATH} from '@/lib/development-preview';
export const metadata={title:'Importación · revisión local de diseño',robots:{index:false,follow:false}};
export default async function Page(){
  if(!isImportDesignPreview(IMPORT_DESIGN_PREVIEW_PATH,process.env.NODE_ENV))notFound();
  const {ImportWorkspace}=await import('@/features/imports/components/import-workspace');
  return <ManagementShell account={{username:'revision-local',initials:'DL',roleNames:['Secretaría · simulada']}} navigation={[{label:'Administración · diseño local',items:[{href:'/dev/imports',label:'Importación de datos',icon:'review'}]}]}><ImportWorkspace/></ManagementShell>;
}
