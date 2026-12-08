/* Painted set details use the artwork's coordinate system (512 × 341⅓).
 Window apertures, mullions and props are specified per image so the scene
 can pan and zoom as a single plane without sliding the effects over the room. */
const sets = {
  door: {
    sky: [
      '0,81 9,70 18,63 34,59 58,51 58,97 0,106',
    ],
    birds: [-30, 89, 125, -4, 0.61, 18, 0.41],
    water: [[4,175,22],[14,183,18],[32,179,16],[6,192,12]],
  },
  room: {
    sky: [
      '17,55 51.4,64 51.4,81 16.6,79',
      '65,67 90.5,73 95.7,82 65,85',
    ],
    birds: [-25, 70, 154, 9, 0.72, 17, 0.45],
    disc: [428.5,179.3,19.8,2.75],
    ornament: [253,11], page: [318,202.5,.97], shade:[253,170,.97],
    glow: [221,202,102,8,-5],
  },
  reading: {
    sky: [
      '164.7,50 194.8,47.7 194.8,86 186,86 181,80 172,83 164.7,82',
      '199.8,47.5 231.4,46.6 231.4,86 199.8,89',
      '237.6,46.3 376,42 376,75 365,82 352,86 348,67 346.5,57 345.8,50 345.1,48.5 344.3,57 341,66 337,73 330,81 320,77 313,76 303,72 297,69 289,67 270,65 264,65 255,68 245,72 237.6,76',
    ],
    birds: [126, 55, 297, -2, 0.96, 19, 0.444], steam: [453,216,.92],
  },
  listening: {
    sky: [
      '0,0 16.7,0 16.7,21 0,18',
      '20.8,0 58,0 58,26.5 21,21.4',
      '62.2,0 98.4,0 98.4,33 62.2,27.1',
      '111,0 150,0 150,40.3 110.7,34.6',
      '154,0 187.2,0 187.2,46.7 154,40.9',
      '191.2,0 214.2,6 216.6,28 216.5,52 191.1,47.3',
      '220,16.5 223.6,20 229.1,31 230.3,54 221.7,52.8',
    ],
    birds: [-35, 11.2, 305, 25, 0.8, 19, 0.55],
    water:[[75,166,14],[70,178,17],[114,153,15],[121,164,20],[144,175,15],[155,157,10]],
    disc:[306.2,158.9,34.7,5.2], glow:[244,215,84,8,1],
  },
  speaking: {
    sky: [
      '11.5,84 31,69 37,73 44,61 52,65 54,54 60,58 65,56 72,51 80,57 87.5,56 87.5,77 81,80 78,74 76,84 71,84 70,81 64,77 60,88 56,90 53,100 40,100 29,94 24,94 20,104 11.5,103',
      '94.6,57 113,57 126,60 132,56 137,48 240,41 240,121 220,116 220,83 217,80 216,73 212,70 210,57 207,48 206.7,43 205,51 201,59 200,67 197,73 195,88 192,91 192,107 168,96 147,100 125,96 117,77 114,72 112,81 109,95 95,105',
    ],
    birds: [-33, 75, 315, -15, 0.78, 19, 0.55],
    bus:true,
    water:[[38,165,14],[54,155,14],[102,170,14],[135,163,18],[153,158,12]],
  },
  writing: {
    sky: [
      '66,45 69,33 116,33 120.2,39 120.2,87 110,89 107,68 104,58 102.3,45 101.3,42 100.7,54 97.2,63 94,73 91,87 72,95 66,93',
      '139,39 142,33 189,33 192.3,39 192.3,86 182,84 178,81 169,88 153,89 139,94',
      '209,40 212.7,32 258,32 262.5,39 262.5,71 256,64 251,60 249,53 245,49 243,44 242,39 241,47 237.5,48 235,55 231,59 224,64 216,70 209,79',
    ],
    birds: [27, 56, 273, -2, 0.84, 18, 0.48],
    page:[390,240,.96], steam:[456,201,.76], glow:[226,245,80,8,-4],
  },
};
const wing='<path d="M-2.4 .72q1.7-.9 3-.4l1.5.85 1.3.35-1.1.35-.58.47-2-.24-2.4 1.25.62-1.45-1.36-.36Z"/><path class="amb-wing" d="M-5.1-2.4Q-2.9-2.2-.2.3Q1.8-2.9 5-3.2Q2.7-1.5.4 1.3L-.35 1.5Q-2.6-.9-5.1-2.4Z"/><path d="M-.7.6Q0 .1.7.5L2.1 1.3.3 1.4-.8 2.2-.5 1.2-1.6.7Z"/>';
function flock(settings) {
  if (!settings.birds) return '';
  const [x,y,dx,dy,size,period,phase=.36]=settings.birds;
  const birds=[[0,0,.93,0],[-10,-4,.73,.19],[-18,2,.64,.37]].map(([bx,by,scale,offset]) =>
    '<g transform="translate('+bx+' '+by+') scale('+scale+')"><g style="--wing-delay:-'+offset+'s">'+wing+'</g></g>').join('');
  return '<g clip-path="url(#amb-window)"><g transform="translate('+x+' '+y+')" fill="#374a52"><g class="amb-flock" style="--travel-x:'+dx+'px;--travel-y:'+dy+'px;--period:'+period+'s;--start:-'+(period*phase)+'s"><g transform="scale('+size+')">'+birds+'</g></g></g></g>';
}
function ripples(lines=[]) {
  return lines.map(([x,y,w],i)=>'<g transform="translate('+x+' '+y+')"><path class="amb-ripple" style="--cycle:'+(3.2+i%3*.45)+'s;--offset:-'+(i*.74)+'s" d="M0 0q'+(w*.20)+' -.55 '+(w*.44)+' .08t'+(w*.56)+' -.1" fill="none" stroke="#ffefbc" stroke-width=".8" stroke-linecap="round"/></g>').join('');
}
function vinyl(settings) {
  if (!settings.disc) return '';
  const [x,y,rx,ry]=settings.disc;
  return '<g transform="translate('+x+' '+y+') scale('+rx+' '+ry+')"><g class="amb-vinyl"><path d="M-.91 .1 A.91 .91 0 0 1 -.42 -.81 M.6 .58 A.85 .85 0 0 1 -.04 .83" fill="none" stroke="#e5d3ac" stroke-width=".045" opacity=".59"/><path d="M-.72 .13 A.74 .74 0 0 1 -.29 -.69" fill="none" stroke="#e7dac4" stroke-width=".04" opacity=".55"/><path d="M.22 .06l.1 .05" stroke="#fff2bf" stroke-width=".07" stroke-linecap="round"/></g></g>';
}
function wisps([x,y,size]) {
  return '<g transform="translate('+x+' '+y+') scale('+size+')"><g class="amb-steam" fill="none" stroke="#fff6dc" stroke-linecap="round"><path d="M-2 .5c-3-3 4-6 1-10s-1-6 1-8" stroke-width="1.1"/><path d="M1.2-2c1.8-2-.5-4.1.1-6.2" stroke-width=".65"/></g></g>';
}
function paper([x,y,size]) {
  return '<g transform="translate('+x+' '+y+') scale('+size+')"><g class="amb-paper"><path d="M0 0q9-1.4 15-3.4Q12-.3 10 1Z" fill="#f8dfad" stroke="#c5a16c" stroke-width=".32"/></g></g>';
}
function sun([x,y,rx,ry,angle]){
  return '<g transform="translate('+x+' '+y+') rotate('+angle+')"><g class="amb-daylight"><ellipse rx="'+rx+'" ry="'+ry+'" fill="url(#amb-light)"/></g></g>';
}
function foliageShadow([x,y,size]){
  return '<g transform="translate('+x+' '+y+') scale('+size+')"><g class="amb-foliage" fill="#493d25" filter="url(#amb-diffuse)"><path d="M-19 12Q1 3 18-13M-8 7q2-7-1-13M1 2q9-1 17 2M8-4q2-7 0-12" fill="none" stroke="#493d25" stroke-width=".75"/><path d="M-9 2q-7-3-7-8 8 2 7 8m.5-5q-3-5-.5-8 4 3 .5 8M4 2q6-5 9-2-3 4-9 2m10 0q5-3 8 0-4 4-8 0M8-8q-6-4-5-8 5 2 5 8m5 0q-1-5 3-9 2 5-3 9m5-7q2-7 6-7 0 5-6 7Z"/></g></g>';
}
function paperSwallow([x,y]){
  // The tether and the folded bird share a pivot. A shallow offset shadow
  // separates the paper from the atlas hung behind it.
  return '<g class="amb-ornament" transform="translate('+x+' '+y+')"><circle r=".85" fill="#65533b"/><g class="amb-mobile"><path d="M0 .8Q-.6 19 0 39" fill="none" stroke="#695c49" stroke-width=".5"/><g transform="translate(0 42)"><g class="amb-fold"><path d="m-14-6 10 3 6-8 1 10 11-3-5 5-4 1-4 3-10 3 6-6Z" fill="#66452e" opacity=".21" transform="translate(1.35 1.6)"/><path d="m-15-7 13 4 4-9 2.4 9.4L14-6l-3.4 5.6-5.5 2.1-4.7 2.7-11 3.2 6.6-6.8Z" fill="#b85538" stroke="#794230" stroke-width=".32" stroke-linejoin="round"/><path d="m-15-7 13 4 2.4 7.4-4.8-5.7Z" fill="#e88658"/><path d="m2-12 2.4 9.4-4 7L-2-3Z" fill="#ffbe80"/><path d="m.4 4.4 4-7L14-6l-3.4 5.6-5.5 2.1Z" fill="#d96c44"/><path d="m-9.9 7.6 5.9-6.8 4.4 3.6Z" fill="#9b4635"/></g></g></g></g>';
}
// The hand-painted bus is lifted from the original frame. The matching
// clean plate covers just its previous parking spot, retaining the parapet.
// At 512 units the near roadway edge is y = 151.03 + .024x.
function bridgeTraffic() {
  return '<g class="amb-traffic"><image href="/assets/workshop/bridge-repair.png" x="112.667" y="137.333" width="35.333" height="18"/>'+
    '<g mask="url(#amb-bridge)"><g transform="translate(108 2.592)"><g class="amb-bus"><image href="/assets/workshop/bridge-bus.png" x="112.667" y="137.333" width="35.333" height="18"/></g></g></g></g>';
}
function bridgeMask() {
  // Foreground jamb, streetlamp, centre mullion, rail finials and riverbank
  // flowers occlude the near lane. Keep wheels seated just behind the rail.
  return '<mask id="amb-bridge" maskUnits="userSpaceOnUse" x="0" y="117" width="215" height="42"><path fill="white" d="M11.8 118H210V136Q201 135 198 140Q190 137 186.5 143Q180 140 173.4 150L171 155.1 11.8 151.3Z"/>'+
    '<path d="M24.4 117h5l-.3 7 1.1 1v1.9l-1.4 1.1-.25 24.5H25l-.3-24.4-1.4-.8v-2.5l1.1-.7Z M87.2 117l6.2.2.5 38.9-6.9-.4Z M39.6 151.9v-2.7l.7-.7-.3-1.8.8-1.1 1.1-.1.9 1.2-.2 1.9.6.7v2.8z M124 154v-1.8q1.3-1.5 3.8-.7l.1 2.5z M162 155v-3.2l.8-.8.1-1.7.6-1.1.9.1.8 1.1v1.7l.7.8v3.1z" fill="black"/></mask>';
}
function apertures(id,windows) {
  return '<clipPath id="'+id+'" clipPathUnits="userSpaceOnUse">'+windows.map(corners=>'<polygon points="'+corners+'"/>').join('')+'</clipPath>';
}
let atmosphereSequence = 0;

export function createAtmosphere(host) {
  const prefix = 'workshop-air-' + (++atmosphereSequence) + '-';
  let current;

  function update(scene, { active, playing, reduced }) {
    const set = sceneSettings(scene);
    if (scene !== current) {
      current = scene;
      if (!set) {
        host.replaceChildren();
      } else {
        const defs = apertures('amb-window', set.sky)
          + (set.bus ? bridgeMask() : '')
          + '<radialGradient id="amb-light"><stop stop-color="#ffe38e" stop-opacity=".85"/><stop offset="1" stop-color="#ffdf94" stop-opacity="0"/></radialGradient>'
          + (set.shade ? '<filter id="amb-diffuse" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation=".82"/></filter>' : '');
        const layers = flock(set) + ripples(set.water) + vinyl(set)
          + (set.steam ? wisps(set.steam) : '') + (set.glow ? sun(set.glow) : '')
          + (set.shade ? foliageShadow(set.shade) : '') + (set.page ? paper(set.page) : '')
          + (set.bus ? bridgeTraffic() : '') + (set.ornament ? paperSwallow(set.ornament) : '');
        host.innerHTML = ('<svg width="100%" height="100%" viewBox="0 0 512 341.3333" preserveAspectRatio="none" focusable="false" aria-hidden="true"><defs>'
          + defs + '</defs>' + layers + '</svg>')
          .replace(/(id="|url\(#)(amb-window|amb-bridge|amb-light|amb-diffuse)/gu, '$1' + prefix + '$2');
      }
    }
    host.dataset.awake = String(Boolean(set && active && !reduced));
    host.dataset.displayed = String(Boolean(set && active));
    host.dataset.record = String(playing);
    host.dataset.set = scene || '';
  }

  return { update };
}

function sceneSettings(scene) {
  return Object.hasOwn(sets, scene) ? sets[scene] : null;
}
