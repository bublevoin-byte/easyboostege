/* Small hand-drawn atlas, projected from longitude/latitude. The four pins use city centres. */
let sequence = 0;
const width = 620, height = 678;
const project = (lon, lat) => [75 + (lon + 10.1) * 40, 48 + (59.15 - lat) * 63];
const coord = (n) => Number(n.toFixed(2));
function line(pairs, closed = false) {
  return pairs.trim().split(/\s+/).map((pt, i) => {
    const [x, y] = project(...pt.split(',').map(Number));
    return (i ? 'L' : 'M') + coord(x) + ',' + coord(y);
  }).join(' ') + (closed ? 'Z' : '');
}
const gb = line(`-5.00,58.59 -4.68,58.54 -4.43,58.58 -4.18,58.54 -3.86,58.60 -3.35,58.65 -3.08,58.63 -3.02,58.52 -3.14,58.32 -3.39,58.13 -3.67,58.04 -3.83,57.85 -3.99,57.82 -4.02,57.70 -4.24,57.58 -4.04,57.61 -3.76,57.69 -3.31,57.73 -3.04,57.66 -2.52,57.66 -2.23,57.68 -1.88,57.65 -1.78,57.53 -1.77,57.45 -1.91,57.35 -2.07,57.15 -2.12,56.98 -2.36,56.79 -2.55,56.65 -2.59,56.57 -2.77,56.47 -3.09,56.44 -2.84,56.39 -2.66,56.28 -2.59,56.25 -2.87,56.16 -3.16,56.05 -3.48,56.00 -3.12,55.97 -2.77,56.05 -2.62,56.06 -2.40,55.95 -2.13,55.92 -2.03,55.81 -1.82,55.70 -1.69,55.63 -1.64,55.45 -1.55,55.29 -1.49,55.08 -1.39,54.99 -1.33,54.81 -1.17,54.65 -0.98,54.61 -0.74,54.53 -0.38,54.36 -0.36,54.23 -0.07,54.13 -0.21,54.06 -0.13,53.91 0.13,53.63 -0.08,53.62 -0.39,53.72 -0.17,53.62 0.05,53.58 0.23,53.46 0.35,53.31 0.34,53.11 0.20,52.96 0.01,52.92 0.19,52.79 0.39,52.81 0.51,52.97 0.82,52.96 1.21,52.95 1.44,52.87 1.68,52.76 1.74,52.52 1.65,52.34 1.58,52.19 1.36,51.97 1.27,51.94 1.23,51.87 0.99,51.80 1.02,51.74 0.88,51.69 0.97,51.61 0.80,51.54 0.57,51.53 0.37,51.48 0.56,51.45 0.82,51.42 0.90,51.35 1.10,51.37 1.44,51.39 1.42,51.29 1.40,51.20 1.36,51.15 1.21,51.08 1.01,51.05 0.96,50.91 0.76,50.93 0.61,50.87 0.37,50.81 0.26,50.74 0.07,50.78 -0.20,50.82 -0.50,50.80 -0.78,50.72 -0.96,50.78 -1.06,50.78 -1.16,50.83 -1.31,50.85 -1.39,50.79 -1.56,50.72 -1.73,50.72 -1.96,50.70 -1.95,50.61 -2.06,50.58 -2.23,50.60 -2.46,50.54 -2.53,50.61 -2.73,50.68 -2.93,50.73 -3.16,50.68 -3.34,50.60 -3.48,50.60 -3.49,50.49 -3.53,50.42 -3.64,50.37 -3.67,50.23 -3.79,50.19 -3.85,50.24 -3.99,50.30 -4.16,50.32 -4.22,50.36 -4.44,50.34 -4.65,50.32 -4.79,50.22 -4.91,50.23 -5.03,50.15 -5.07,50.04 -5.21,49.96 -5.28,50.08 -5.44,50.11 -5.67,50.06 -5.72,50.08 -5.63,50.18 -5.48,50.22 -5.42,50.21 -5.28,50.29 -5.14,50.40 -5.02,50.44 -5.05,50.55 -4.82,50.59 -4.75,50.68 -4.60,50.75 -4.55,50.92 -4.56,51.02 -4.38,51.01 -4.20,51.11 -4.22,51.19 -4.03,51.21 -3.76,51.24 -3.51,51.23 -3.26,51.18 -3.04,51.22 -2.99,51.34 -2.72,51.50 -2.62,51.62 -2.68,51.64 -2.87,51.56 -3.15,51.49 -3.27,51.38 -3.53,51.40 -3.69,51.51 -3.80,51.60 -3.95,51.59 -4.16,51.54 -4.31,51.57 -4.25,51.65 -4.41,51.70 -4.61,51.72 -4.68,51.66 -4.91,51.59 -5.06,51.61 -5.15,51.69 -5.09,51.73 -5.26,51.86 -5.32,51.90 -5.17,51.99 -5.04,52.01 -4.86,52.02 -4.64,52.10 -4.49,52.15 -4.33,52.22 -4.16,52.24 -4.08,52.38 -4.05,52.49 -4.08,52.55 -4.08,52.68 -4.13,52.79 -4.24,52.92 -4.44,52.91 -4.65,52.82 -4.75,52.79 -4.70,52.90 -4.56,52.97 -4.36,53.03 -4.30,53.13 -4.20,53.21 -4.00,53.24 -3.84,53.30 -3.65,53.29 -3.52,53.32 -3.28,53.32 -3.11,53.26 -3.16,53.37 -3.07,53.44 -3.00,53.42 -3.04,53.53 -3.08,53.63 -3.00,53.74 -3.06,53.83 -3.04,53.94 -2.87,53.99 -2.88,54.06 -2.81,54.14 -2.91,54.21 -3.07,54.17 -3.19,54.10 -3.21,54.06 -3.24,54.14 -3.40,54.21 -3.42,54.36 -3.57,54.52 -3.58,54.66 -3.49,54.76 -3.37,54.88 -3.14,54.95 -3.12,54.99 -3.36,55.00 -3.53,54.98 -3.65,54.92 -3.80,54.84 -3.98,54.79 -4.05,54.77 -4.14,54.86 -4.29,54.76 -4.36,54.68 -4.40,54.71 -4.41,54.80 -4.60,54.78 -4.81,54.64 -4.86,54.68 -4.93,54.80 -5.09,54.98 -5.04,55.02 -4.86,54.91 -4.86,55.02 -5.01,55.12 -4.89,55.23 -4.75,55.37 -4.66,55.46 -4.66,55.58 -4.84,55.65 -4.91,55.78 -4.89,55.90 -4.77,55.95 -4.94,55.99 -5.07,55.88 -5.15,55.93 -5.19,55.83 -5.32,55.87 -5.38,55.84 -5.42,55.72 -5.51,55.58 -5.56,55.47 -5.77,55.29 -5.80,55.37 -5.70,55.51 -5.67,55.69 -5.55,55.83 -5.66,55.90 -5.64,56.01 -5.53,56.14 -5.58,56.24 -5.47,56.32 -5.46,56.42 -5.39,56.46 -5.41,56.54 -5.29,56.64 -5.49,56.62 -5.71,56.67 -5.91,56.68 -6.19,56.70 -6.03,56.79 -5.90,56.83 -5.80,56.95 -5.87,57.05 -5.67,57.13 -5.67,57.20 -5.54,57.25 -5.68,57.35 -5.82,57.36 -5.76,57.48 -5.69,57.52 -5.78,57.62 -5.68,57.67 -5.59,57.70 -5.71,57.82 -5.64,57.87 -5.45,57.87 -5.37,57.95 -5.48,58.04 -5.39,58.09 -5.36,58.21 -5.17,58.25 -5.16,58.38 -5.02,58.42 -5.07,58.52`,true);
const ir = line(`-7.38,55.37 -7.16,55.29 -7.04,55.20 -6.96,55.15 -6.72,55.19 -6.52,55.23 -6.35,55.24 -6.18,55.17 -6.03,55.12 -5.98,54.98 -5.86,54.87 -5.73,54.84 -5.71,54.76 -5.86,54.65 -5.69,54.68 -5.54,54.64 -5.47,54.46 -5.54,54.34 -5.62,54.25 -5.79,54.23 -5.89,54.15 -5.96,54.02 -6.08,54.00 -6.24,54.10 -6.16,53.99 -6.32,53.96 -6.37,53.82 -6.23,53.72 -6.18,53.61 -6.13,53.48 -6.06,53.40 -6.16,53.34 -6.05,53.20 -6.01,53.09 -6.03,52.95 -6.06,52.83 -6.16,52.73 -6.20,52.59 -6.27,52.46 -6.35,52.38 -6.35,52.24 -6.50,52.17 -6.65,52.17 -6.82,52.24 -7.03,52.15 -7.10,52.12 -7.37,52.13 -7.56,52.04 -7.62,51.99 -7.82,51.96 -8.00,51.86 -8.21,51.83 -8.30,51.75 -8.48,51.75 -8.55,51.63 -8.77,51.61 -8.89,51.55 -9.11,51.52 -9.24,51.47 -9.50,51.48 -9.61,51.45 -9.80,51.45 -9.67,51.56 -9.83,51.54 -9.91,51.57 -9.67,51.68 -9.62,51.72 -9.94,51.62 -10.10,51.61 -10.02,51.70 -9.89,51.77 -10.18,51.74 -10.36,51.80 -10.31,51.88 -10.38,51.91 -10.20,51.98 -10.00,52.04 -9.86,52.07 -10.03,52.11 -10.23,52.09 -10.46,52.10 -10.47,52.17 -10.20,52.21 -10.06,52.28 -9.82,52.24 -9.87,52.37 -9.70,52.41 -9.67,52.56 -9.48,52.57 -9.58,52.68 -9.76,52.64 -9.93,52.56 -9.86,52.68 -9.64,52.74 -9.54,52.80 -9.49,52.95 -9.46,53.15 -9.30,53.15 -9.14,53.14 -9.03,53.24 -9.19,53.25 -9.47,53.22 -9.68,53.28 -9.90,53.31 -10.10,53.40 -10.14,53.46 -10.02,53.53 -10.14,53.57 -10.00,53.63 -9.87,53.59 -9.72,53.62 -9.89,53.75 -9.95,53.80 -9.78,53.86 -9.63,53.85 -9.58,53.89 -9.83,53.96 -9.96,54.00 -10.13,53.94 -10.13,54.03 -9.99,54.10 -9.84,54.16 -10.02,54.21 -10.10,54.28 -9.93,54.31 -9.82,54.32 -9.64,54.29 -9.56,54.34 -9.38,54.30 -9.19,54.31 -9.06,54.24 -8.96,54.29 -8.75,54.27 -8.64,54.35 -8.50,54.34 -8.47,54.43 -8.28,54.49 -8.21,54.57 -8.10,54.61 -8.20,54.65 -8.50,54.63 -8.69,54.65 -8.81,54.70 -8.78,54.81 -8.60,54.83 -8.48,54.92 -8.43,55.00 -8.34,55.02 -8.30,55.11 -8.16,55.15 -8.00,55.16 -7.91,55.21 -7.83,55.16 -7.81,55.23 -7.67,55.29 -7.59,55.26 -7.50,55.17 -7.45,55.23`,true);
const border=line('-7.28,55.06 -7.37,55.00 -7.41,54.91 -7.54,54.84 -7.66,54.79 -7.71,54.70 -7.92,54.64 -7.83,54.56 -7.71,54.56 -7.72,54.47 -8.08,54.49 -8.17,54.46 -8.02,54.37 -7.91,54.29 -7.73,54.24 -7.55,54.15 -7.43,54.13 -7.28,54.11 -7.20,54.19 -7.08,54.22 -7.03,54.34 -6.87,54.35 -6.81,54.22 -6.70,54.18 -6.66,54.10 -6.60,54.04 -6.42,54.04 -6.36,54.08 -6.24,54.10');
const ni=border+line('-6.04,53.95 -5.20,54.23 -5.20,55.49 -7.00,55.49 -7.28,55.06').replace('M','L')+'Z';
const islands=[
  '-6.96,58.52 -6.77,58.45 -6.54,58.46 -6.22,58.51 -6.16,58.40 -6.32,58.20 -6.35,58.12 -6.45,58.11 -6.47,57.99 -6.73,57.91 -6.90,57.79 -7.02,57.76 -7.13,57.83 -7.08,57.91 -6.94,58.02 -7.02,58.11 -6.88,58.20 -7.00,58.22 -7.04,58.34',
  '-6.59,57.69 -6.41,57.69 -6.31,57.63 -6.24,57.50 -6.12,57.44 -6.15,57.35 -5.99,57.30 -5.82,57.35 -5.76,57.27 -5.87,57.19 -5.99,57.13 -6.00,57.05 -6.13,57.10 -6.18,57.22 -6.28,57.18 -6.36,57.24 -6.28,57.36 -6.54,57.35 -6.67,57.40 -6.76,57.45 -6.70,57.52 -6.54,57.49 -6.65,57.57',
  '-7.43,57.70 -7.20,57.64 -7.12,57.53 -7.19,57.49 -7.33,57.51 -7.41,57.58',
  '-7.41,57.43 -7.21,57.39 -7.22,57.29 -7.19,57.20 -7.27,57.09 -7.39,57.13 -7.42,57.25',
  '-6.16,56.67 -6.04,56.60 -5.89,56.58 -5.73,56.49 -5.67,56.45 -5.81,56.34 -6.12,56.31 -6.32,56.30 -6.34,56.36 -6.18,56.40 -6.04,56.46 -6.19,56.50 -6.28,56.56',
  '-6.46,55.90 -6.35,55.91 -6.22,55.84 -6.11,55.76 -6.12,55.64 -6.25,55.59 -6.38,55.62 -6.34,55.70 -6.45,55.75',
  '-6.06,56.12 -5.90,56.10 -5.81,55.98 -5.93,55.89 -6.03,55.80 -6.12,55.85 -6.10,55.95',
  '-5.30,55.72 -5.19,55.69 -5.11,55.56 -5.13,55.46 -5.26,55.42 -5.38,55.47 -5.37,55.59',
  '-4.60,54.39 -4.36,54.40 -4.31,54.29 -4.42,54.18 -4.61,54.08 -4.79,54.06 -4.75,54.14',
  '-4.66,53.41 -4.47,53.43 -4.29,53.41 -4.04,53.31 -4.09,53.25 -4.28,53.16 -4.42,53.12 -4.53,53.21 -4.63,53.27',
  '-1.59,50.66 -1.45,50.72 -1.28,50.77 -1.10,50.72 -1.10,50.65 -1.31,50.57',
  '-3.34,59.10 -3.11,59.13 -2.94,59.04 -2.81,58.97 -2.93,58.89 -3.10,58.94 -3.23,58.98',
  '-3.41,58.93 -3.23,58.88 -3.19,58.80 -3.31,58.79',
  '-2.90,59.19 -2.77,59.21 -2.73,59.15 -2.83,59.10',
  '-2.68,59.32 -2.54,59.31 -2.56,59.25 -2.66,59.23'
].map(s=>line(s,true)).join(' ');
const cities = {
  reading: {xy:project(-3.188,55.954),label:[388,202,161],name:'Эдинбург',subject:'Чтение'},
  listening:{xy:project(-2.978,53.408),label:[134,384,181],name:'Ливерпуль',subject:'Аудирование'},
  writing:{xy:project(-1.258,51.752),label:[224,511,151],name:'Оксфорд',subject:'Письмо'},
  speaking:{xy:project(-0.128,51.507),label:[463,562,146],name:'Лондон',subject:'Говорение'},
};
const art = {
  reading:'M-16-8h32v-10l-4 2v-6l-4 2v-8l-3 2v6h-6v-7l-3 2v4l-4-2v10l-4 2Z',
  listening:'M-13-7v-13h3v-7l2-5 2 5v7h3v5h5v-5h3v-7l2-5 2 5v7h3v13Z',
  writing:'M-12-7v-4h2v-9h-2v-2h2q0-7 8-9l2-4 2 4q8 2 8 9h2v2h-2v9h2v4Z',
  speaking:'M-4-8v-19l-2-1 2-2v-4l4-9 4 9v4l2 2-2 1v19Z'
};
function cityNode(key) {
  const c=cities[key],[x,y]=c.xy.map(coord),[lx,ly,w]=c.label;
  const endX=lx>x?lx:lx+w, midY=ly+32;
  return `<g class="atlas-city" role="button" tabindex="0" data-workshop-skill="${key}" aria-label="${c.name} — ${c.subject}">
    <path d="M${x} ${y} L${endX+(endX>x?-9:9)} ${midY} H${endX}" fill="none" stroke="#183f44" stroke-width="2.4" stroke-linecap="round" pointer-events="none"/>
    <g aria-hidden="true" transform="translate(${x},${y})"><path d="${art[key]}" fill="#536e59" stroke="#fff3c5" stroke-width="1.2"/><circle r="10" fill="#fff5cf"/><circle class="atlas-pin" r="6.5"/><circle r="23" fill="transparent"/></g>
    <g class="atlas-interactive-label" transform="translate(${lx},${ly})"><rect x="-4" y="-5" width="${w+8}" height="69" fill="transparent"/><path class="atlas-flag-shadow" transform="translate(2 3)" d="M0 0H${w-8}L${w} 8V59H0Z"/><path class="atlas-flag" d="M0 0H${w-8}L${w} 8V59H0Z"/><text class="atlas-tag" x="11" y="25">${c.name}</text><text class="atlas-tag-sub" x="12" y="47">${c.subject}</text></g>
  </g>`;
}
function hills() {
  const areas=[[-4.7,57.35,55,60],[-3.25,56.95,39,36],[-3.15,54.51,17,15],[-3.80,52.90,15,26],[-2.11,54.17,9,28],[-8.53,53.76,22,24]];
  return areas.map(([lon,lat,rx,ry],index)=>{
    const [cx,cy]=project(lon,lat);
    let marks='';
    for(let n=0;n<30;n++){
      const ang=n*2.39996+index,rad=Math.sqrt((n+.3)/30);
      const px=coord(cx+Math.cos(ang)*rx*rad),py=coord(cy+Math.sin(ang)*ry*rad);
      const h=3+(n%4);
      marks+=`<path d="M${px-4} ${py+h/2}l4 ${-h} 5 ${h}m-5 ${-h} 1 ${h-1}"/>`;
    }
    return marks;
  }).join('');
}
export function mountAtlas(host, onSelect) {
  const id='uk-atlas-'+(++sequence)+'-', full=gb+' '+ir+' '+islands;
  const texture=`<pattern id="${id}ink" width="9" height="7" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".65" fill="#274e45" opacity=".20"/><circle cx="6.2" cy="4.5" r=".42" fill="#274e45" opacity=".23"/></pattern>`;
  host.innerHTML=`<div class="atlas-sea"><svg class="atlas-map-art" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Карта Великобритании. Выбери город для занятия.">
  <defs>${texture}<clipPath id="${id}land"><path d="${full}"/></clipPath><clipPath id="${id}ire"><path d="${ir}"/></clipPath><path id="${id}all" d="${full}"/><linearGradient id="${id}paper" x1="0" y1="0" x2=".8" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#b3cbb0"/><stop offset=".55" stop-color="#e7dfac"/><stop offset="1" stop-color="#f2dfa3"/></linearGradient></defs>
  <g class="atlas-landscape">
    <g fill="none" stroke-linejoin="round" aria-hidden="true"><use href="#${id}all" stroke="#9bcabe" stroke-width="39" opacity=".10"/><use href="#${id}all" stroke="#204f50" stroke-width="36"/><use href="#${id}all" stroke="#9bcabe" stroke-width="23" opacity=".25"/><use href="#${id}all" stroke="#34655f" stroke-width="21"/><use href="#${id}all" stroke="#a5d2b8" stroke-width="11" opacity=".34"/><use href="#${id}all" stroke="#4d7b6e" stroke-width="9"/></g>
    <use href="#${id}all" transform="translate(2.4 4.4)" fill="#2b534d" stroke="#30584e" stroke-width="3"/>
    <path d="${gb+' '+islands}" fill="url(#${id}paper)" stroke="#f2e6b8" stroke-width="2" stroke-linejoin="round"/>
    <path d="${ir}" fill="#88a78f" stroke="#bdd2ab" stroke-width="1.6"/>
    <g clip-path="url(#${id}ire)"><path d="${ni}" fill="#d4d9ad"/><path d="${border}" fill="none" stroke="#6a8a75" stroke-width="1.3" stroke-dasharray="3 3"/></g>
    <g clip-path="url(#${id}land)" aria-hidden="true"><g fill="#6e997a" opacity=".32"><path d="M190 94q55-4 85 53t106 13l-22 38q-32-26-61-16t-53 32l-44-30z"/><path d="M201 128q47-23 86 38t62 23l-12 29-71-5-53 33z"/><path d="M292 303q40 18 56 33l8 26-25 21-35-26Z"/><path d="M281 398q47-9 60 16l-16 57-40-21Z"/></g><g fill="none" stroke="#748d6e" stroke-width="1.25" opacity=".62">${hills()}</g><path d="${line('-2.02,51.66 -1.71,51.69 -1.42,51.70 -1.26,51.75 -1.17,51.60 -0.97,51.49 -0.78,51.54 -0.58,51.52 -0.39,51.44 -0.13,51.51 0.17,51.48 0.45,51.46 0.75,51.51')}" fill="none" stroke="#79a394" stroke-width="1.5"/><path d="${line('-4.64,57.13 -4.44,57.29 -4.34,57.38')}" stroke="#649988" stroke-width="2.7"/><use href="#${id}all" fill="url(#${id}ink)"/></g>
    <g class="atlas-route" pointer-events="none"><path class="atlas-trail" fill="none" stroke="#6a4532" stroke-width="4.1" opacity=".8"/><path class="atlas-flight" fill="none" stroke="#ffb656" stroke-width="3" stroke-linecap="round"/><circle class="atlas-traveler" r="7" fill="#fff4ba" stroke="#a9512e" stroke-width="3" visibility="hidden"/></g>
    ${Object.keys(cities).map(cityNode).join('')}
  </g></svg><p class="atlas-map-note" aria-live="polite"></p></div>`;
  const svg=host.querySelector('.atlas-map-art'), flight=host.querySelector('.atlas-flight'),trail=host.querySelector('.atlas-trail'),dot=host.querySelector('.atlas-traveler'),note=host.querySelector('.atlas-map-note');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let current = null;
  let frame = 0;
  let settle = null;

  function cancel() {
    cancelAnimationFrame(frame);
    frame = 0;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    for (const path of [flight, trail]) path.setAttribute('d', '');
    dot.setAttribute('visibility', 'hidden');
    note.textContent = '';
    settle?.(false);
    settle = null;
  }

  function setCurrent(key) {
    cancel();
    current = Object.hasOwn(cities, key) ? key : null;
    for (const node of host.querySelectorAll('[data-workshop-skill]')) {
      if (node.dataset.workshopSkill === current) node.setAttribute('aria-current', 'location');
      else node.removeAttribute('aria-current');
    }
  }

  function fly(key) {
    if (!Object.hasOwn(cities, key)) return Promise.resolve(false);
    cancel();
    if (reduce.matches) return Promise.resolve(true);

    const from = current && current !== key ? cities[current].xy
      : key === 'speaking' ? project(0.38, 50.76) : cities.speaking.xy;
    const to = cities[key].xy;
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const midX = coord((to[0] + from[0]) / 2 + Math.min(39, distance * .19));
    const midY = coord((to[1] + from[1]) / 2 - Math.min(37, distance * .17));
    const pathData = `M${from.join(' ')} Q${midX} ${midY} ${to.join(' ')}`;
    for (const path of [flight, trail]) path.setAttribute('d', pathData);
    const length = Math.max(.1, flight.getTotalLength());
    for (const path of [flight, trail]) path.setAttribute('stroke-dasharray', `${length} ${length}`);
    dot.setAttribute('visibility', 'visible');
    note.textContent = `Отправляемся в город ${cities[key].name}.`;

    const start = performance.now();
    const duration = Math.min(1080, 540 + 1.3 * distance);
    const viewport = [0, 0, width, height];
    const finalWidth = width / 1.25;
    const finalHeight = height / 1.25;
    const destination = [
      (width - finalWidth) * to[0] / width,
      (height - finalHeight) * to[1] / height,
      finalWidth, finalHeight,
    ];
    return new Promise((resolve) => {
      settle = resolve;
      function tick(now) {
        const p = reduce.matches ? 1 : Math.min(1, (now - start) / duration);
        const progress = p * p * (3 - 2 * p);
        const pos = flight.getPointAtLength(length * progress);
        for (const path of [flight, trail]) path.setAttribute('stroke-dashoffset', length * (1 - progress));
        dot.setAttribute('cx', coord(pos.x));
        dot.setAttribute('cy', coord(pos.y));
        svg.setAttribute('viewBox', viewport.map((value, i) =>
          coord(value + (destination[i] - value) * progress)).join(' '));
        if (p < 1) frame = requestAnimationFrame(tick);
        else {
          frame = 0;
          settle = null;
          resolve(true);
        }
      }
      tick(start);
    });
  }

  function marker(key) {
    return Object.hasOwn(cities, key) ? host.querySelector(`[data-workshop-skill="${key}"]`) : null;
  }

  for (const key of Object.keys(cities)) {
    const node = marker(key);
    node.addEventListener('click', () => onSelect(key, node));
    node.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (!event.repeat) onSelect(key, node);
      }
    });
  }
  return { cancel, fly, marker, setCurrent };
}
