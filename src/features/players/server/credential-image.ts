import "server-only";
import sharp from "sharp";
import QRCode from "qrcode";
import type { PlayerCredentialVersion } from "../credential-contract";

const escape = (s: string) => s.replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
/** Plantilla v1 fijada: el PNG se conserva, no se vuelve a generar al descargar. */
export async function renderCredentialImage(data: PlayerCredentialVersion, photo: Uint8Array, verificationUrl: string) {
  const portrait = await sharp(photo, { limitInputPixels: 40000000 }).rotate().resize(200, 260, { fit: "cover" }).png().toBuffer();
  const qr = await QRCode.toBuffer(verificationUrl, { width: 160, margin: 4, errorCorrectionLevel: "M" });
  const lines = [data.leagueName, data.playerName, data.clubName, data.teamName, `Origen: ${data.categoryName}`, data.seasonName,
    `Dorsal de origen: ${data.jerseyNumber ?? "Sin asignar"}`, `Folio: ${data.referenceNumber}`, `Versión ${data.version} · Vigencia: ${data.validUntil}`];
  const wrap=(value:string,max:number)=>{
    const words=value.split(/\s+/);const rows:string[]=[];let line="";
    for(const word of words){for(let i=0;i<word.length;i+=max){const part=word.slice(i,i+max);if(line && line.length+part.length+1>max){rows.push(line);line="";}line+=(line?" ":"")+part;}}
    if(line)rows.push(line);return rows;
  };
  let y=110;
  const text=lines.map((value,i)=>wrap(value,i===1?48:70).map(line=>{const item=`<text x="260" y="${y}" font-size="${i===1?25:19}" fill="#123b4a">${escape(line)}</text>`;y+=30;return item;}).join("")).join("");
  const supplementary=data.participations.map(p=>`${p.categoryName}: ${p.teamName}`).join(" / ");
  y=Math.max(y+45,590);
  const extra=wrap(`Participaciones: ${supplementary || "Categoría de origen"}`,100).map(line=>{const item=`<text x="30" y="${y}" font-size="18" fill="#123b4a">${escape(line)}</text>`;y+=26;return item;}).join("");
  const height=y+130;
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="${height}"><rect width="1100" height="${height}" fill="white"/><rect width="1100" height="65" fill="#123b4a"/><g font-family="sans-serif"><text x="30" y="42" font-size="28" fill="white">Credencial deportiva</text>${text}${extra}<text x="30" y="${y+40}" font-size="18" fill="#123b4a">El QR verifica el documento. No acredita habilitación para un partido.</text><text x="30" y="${y+80}" font-size="17" fill="#526371">La fotografía se utiliza en consultas autorizadas. No autoriza su publicación.</text></g></svg>`;
  return sharp(Buffer.from(svg)).composite([{input:portrait,left:30,top:100},{input:qr,left:50,top:390}]).png().toBuffer();
}
