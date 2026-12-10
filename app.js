const fields = {
  continent: 'CONTINENTE', country: 'PAÍS', region: 'PROVINCIA O REGIÓN', city: 'CIUDAD', locality: 'COMUNIDAD O LOCALIDAD',
  title: 'NOMBRE DE LA HISTORIA', category: 'CATEGORÍA', type: 'TIPO DE RELATO', summary: 'RESUMEN CORTO DEL DOCUMENTO', originalSummary: 'RESUMEN DE LA HISTORIA', full: 'HISTORIA COMPLETA',
  docOrigin: 'CONTEXTO Y ORIGEN', docNarrative: 'DESARROLLO NARRATIVO', docMeaning: 'SIGNIFICADO CULTURAL AMPLIADO',
  origin: 'ORIGEN DE LA HISTORIA', epoch: 'ÉPOCA HISTÓRICA', characters: 'PERSONAJES PRINCIPALES', place: 'LUGAR DONDE OCURRE', culture: 'CULTURA O CIVILIZACIÓN',
  traditions: 'TRADICIONES RELACIONADAS', customs: 'COSTUMBRES LOCALES', meaning: 'SIGNIFICADO CULTURAL', language: 'IDIOMA ORIGINAL'
};
const categoryColors = { 'Leyenda': '#dfbb77', 'Mito': '#dfbb77', 'Cuento popular': '#d98b75', 'Epopeya': '#72c9bd', 'Historia histórica': '#72c9bd' };
const registrationStorageKey = 'historiasMundo.inscripciones.v1';
let stories = [], filtered = [], globe, activeIndex = 0, toastTimer, showAllStories = false, hoveredPolygon = null, fallbackZoom = 1, fallbackTurn = 0, fallbackDrag = null;
const $ = id => document.getElementById(id);
const safe = value => String(value || 'Sin información').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const normalizePlace = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
function countryColor(feature) {
  if(feature?.properties?._atlasColor)return feature.properties._atlasColor;
  const props=feature?.properties || {};
  const key=String(props['ISO3166-1-Alpha-3'] || props.ISO_A3 || props.ADMIN || props.name || 'world');
  let hash=2166136261;
  for(let i=0;i<key.length;i++){hash^=key.charCodeAt(i);hash=Math.imul(hash,16777619);}
  // Spread country colors around the hue wheel so neighboring records in the
  // GeoJSON file do not all receive similar shades.
  const hue=((hash>>>0)*137.508)%360;
  return `hsla(${hue},82%,58%,0.9)`;
}
function countryName(feature) {
  const props=feature?.properties || {};
  return props.name || props.ADMIN || props.NAME || props.NAME_EN || 'País';
}
const geoCountryNames = {
  ecuador:'Ecuador', mexico:'México', 'united kingdom':'Reino Unido', 'united kingdom of great britain and northern ireland':'Reino Unido',
  greece:'Grecia', japan:'Japón', mali:'Mali', 'new zealand':'Nueva Zelanda', germany:'Alemania', peru:'Perú', india:'India',
  norway:'Noruega', ireland:'Irlanda', china:'China', egypt:'Egipto', brazil:'Brasil', canada:'Canadá', thailand:'Tailandia',
  australia:'Australia Occidental'
};
const fallbackCoordinates = {
  'México': [20.6843, -88.5678],
  'Mali': [16.7666, -3.0026],
  'China': [34.3416, 108.9398],
  'Irlanda': [53.3498, -6.2603]
};

async function start() {
  // Keep dialogs and navigation available even when file:// blocks the JSON fetch.
  bindEvents();
  try {
    let response=null;
    try{response=await fetch('./historias.json')}catch(error){console.info('Usando el archivo local de respaldo para cargar las historias.')}
    if(response?.ok)stories=await response.json();
    else if(Array.isArray(window.HISTORIAS_DATA))stories=window.HISTORIAS_DATA;
    else throw new Error('No se pudo cargar el archivo de historias.');
    const uniqueStories = new Map();
    stories.forEach(story => {
      const title = String(story[fields.title] || '').replace(/\s+#\d+$/, '').trim();
      if (!title || uniqueStories.has(title)) return;
      story[fields.title] = title;
      const coordinates = fallbackCoordinates[story[fields.country]];
      if ((!Number.isFinite(story.lat) || !Number.isFinite(story.lon) || Math.abs(story.lat) > 90 || Math.abs(story.lon) > 180 || (!story.lat && !story.lon)) && coordinates) {
        [story.lat, story.lon] = coordinates;
      }
      uniqueStories.set(title, story);
    });
    stories = [...uniqueStories.values()]
      .sort((a, b) => a[fields.country].localeCompare(b[fields.country], 'es') || a[fields.title].localeCompare(b[fields.title], 'es'))
      .map((story, index) => ({ ...story, id: index + 1 }));
    // Separate colocated archive entries slightly so each record remains selectable.
    const colocated = new Map();
    stories.forEach(s => {
      const key = `${s.lat},${s.lon}`, index = colocated.get(key) || 0;
      colocated.set(key, index + 1);
      if (index) {
        const angle = index * 2.399, radius = 0.11 * Math.sqrt(index);
        s.lat += Math.sin(angle) * radius;
        s.lon += Math.cos(angle) * radius / Math.max(.25, Math.cos(s.lat * Math.PI / 180));
      }
    });
    filtered = stories.slice();
    buildFilters(); updateStats(); renderList(); renderFeatures(); buildFallbackMarkers(); initGlobe();
    if(!globe)void loadGlobeLibraries();
  } catch (error) {
    $('storyList').innerHTML = '<p class="empty-results">No se pudieron cargar los relatos. Inicia el proyecto desde un servidor local para explorar el archivo.</p>';
    console.error(error);
  }
}
function buildFilters() {
  const continents = [...new Set(stories.map(s=>s[fields.continent]).filter(Boolean))].sort();
  const categories = [...new Set(stories.map(s=>s[fields.category]).filter(Boolean))].sort();
  const countries = [...new Set(stories.map(s=>s[fields.country]).filter(Boolean))].sort();
  $('continentFilter').innerHTML += continents.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join('');
  $('categoryFilter').innerHTML += categories.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join('');
  $('countryFilter').innerHTML += countries.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join('');
}
function updateStats() {
  $('statStories').textContent = stories.length;
  $('mapStoryCount').textContent = stories.length;
  $('statCountries').textContent = new Set(stories.map(s=>s[fields.country])).size;
  $('statCultures').textContent = new Set(stories.map(s=>s[fields.culture]).filter(Boolean)).size;
  $('statLanguages').textContent = new Set(stories.map(s=>s[fields.language]).filter(Boolean)).size;
}
function renderList() {
  $('resultCount').textContent = filtered.length;
  const items = showAllStories ? filtered : filtered.slice(0, 24);
  $('storyList').innerHTML = items.length ? items.map((s,i)=>{const image=storyImage(s);return `<button class="story-row" role="option" data-story="${s.id}" aria-label="Abrir ${safe(s[fields.title])}"><span class="story-thumb${image?'':' story-thumb-empty'}">${image?`<img src="${image}" alt="Ilustración de ${safe(s[fields.title])}" loading="lazy">`:`<span>${String(i+1).padStart(2,'0')}</span>`}</span><span class="story-row-copy"><strong>${safe(s[fields.title])}</strong><small>${safe(s[fields.country])} · ${safe(s[fields.category])}</small><span class="story-row-summary">${safe(s[fields.summary] || s[fields.originalSummary])}</span></span><span class="story-arrow">↗</span></button>`}).join('') : '<p class="empty-results">No encontramos relatos con esos filtros. Prueba otra búsqueda.</p>';
  $('allStories').textContent = showAllStories ? 'MOSTRAR MENOS' : `VER TODAS LAS HISTORIAS (${filtered.length})`;
}
function storyImage(story) {
  const asset = storyImageAsset(story);
  return asset ? `assets/historias/${asset}.webp` : 'assets/historias/ilustracion-relato.svg';
}
function storyImageAsset(story) {
  const title=normalizePlace(story[fields.title]).replace(/\s+#\d+$/, '');
  const matches=[['peguche','cascada-peguche'],['kukulk','kukulkan'],['osiris','osiris-isis'],['kaguya','princesa-kaguya'],['ness','monstruo-lago-ness'],['teseo','teseo-minotauro'],['manco','manco-capac-mama-ocllo'],['ramayana','ramayana']];
  const match=matches.find(([needle])=>title.includes(needle));
  return match?.[1] || null;
}
function buildFallbackMarkers(){
  const world=$('globeFallback')?.querySelector('.fallback-world');
  if(!world)return;
  world.replaceChildren();
  const unique=[...new Map(stories.map(story=>[String(story[fields.title]||'').replace(/\s+#\d+$/,''),story])).values()].slice(0,18);
  unique.forEach(story=>{
    const marker=document.createElement('button');
    marker.type='button';marker.className='fallback-story-marker';
    marker.setAttribute('aria-label',`Abrir ${story[fields.title]} en ${story[fields.country]}`);
    marker.title=`${story[fields.title]} · ${story[fields.country]}`;
    marker.dataset.story=story.id;
    const lat=Math.max(-72,Math.min(72,Number(story.lat)||0));
    const lon=Number(story.lon)||0,visibleLon=Math.max(-76,Math.min(76,((lon+14+540)%360)-180));
    marker.style.left=`${50+visibleLon*.43}%`;
    marker.style.top=`${50-lat*.46}%`;
    marker.style.setProperty('--marker-color',countryColor({properties:{name:story[fields.country]}}));
    const image=document.createElement('img');image.src=storyImage(story);image.alt='';image.loading='lazy';
    marker.append(image);world.append(marker);
  });
}
function renderFeatures() {
  const illustrated = stories.filter(storyImageAsset);
  const unique = (illustrated.length >= 3 ? illustrated : stories).slice(0,3);
  $('featureGrid').innerHTML = unique.map(s=>`<article class="feature-card" tabindex="0" data-story="${s.id}"><span class="category-pill">${safe(s[fields.category])}</span><h3>${safe(s[fields.title].replace(/\s+#\d+$/,''))}</h3><p>${safe(s[fields.summary] || s[fields.originalSummary])}</p><span class="feature-open">ABRIR RELATO ↗</span><span class="feature-place">${safe(s[fields.country])} · ${safe(s[fields.continent])}</span></article>`).join('');
  unique.forEach(s=>{const card=$('featureGrid').querySelector(`[data-story="${s.id}"]`),image=storyImage(s);if(card)card.style.backgroundImage=`linear-gradient(180deg,#0b1a22a8,#0b1a22e8),url('${image}')`;});
}
function homeGlobeView(lat=13) {
  const stage = $('globeStage');
  const aspect = Math.max(.55, Math.min(1, stage.clientWidth / stage.clientHeight));
  return { lat, lng: -14, altitude: Math.min(5.5, (1 + 2.25) / aspect - 1) };
}
function initGlobe() {
  if (typeof window.Globe !== 'function' || !window.THREE) return;
  try {
    const stage = $('globeStage');
    globe = Globe()(document.getElementById('globeViz'))
      .width(Math.max(1, stage.clientWidth))
      .height(Math.max(1, stage.clientHeight))
      .backgroundColor('rgba(0,0,0,0)')
      .globeImageUrl('https://unpkg.com/three-globe/example/img/earth-night.jpg')
      .bumpImageUrl('https://unpkg.com/three-globe/example/img/earth-topology.png')
      .showAtmosphere(true).atmosphereColor('#78cabb').atmosphereAltitude(0.19)
      .pointsData(stories).pointLat('lat').pointLng('lon')
      .pointColor(s=>categoryColors[s[fields.category]] || '#8dd4c1')
      .pointAltitude((s,i)=>0.012+((i%5)*0.001)).pointRadius((s,i)=>0.19+((i%4)*0.035))
      .pointResolution(8).pointLabel(s=>{const image=storyImage(s);return `<div style="padding:7px 9px;background:#10252b;color:#f2f2ed;border:1px solid #7fb8a963;font:11px DM Sans,Arial;max-width:220px">${image?`<img src="${image}" alt="" style="display:block;width:190px;height:100px;object-fit:cover;border-radius:3px;margin-bottom:7px">`:''}<b>${safe(s[fields.title])}</b><br><span style="color:#9aada6">${safe(s[fields.country])} · ${safe(s[fields.category])}</span></div>`})
      .onPointClick(s=>openStory(s.id))
      .onGlobeClick(({lat,lng})=>{const nearest=nearestStory(lat,lng);if(nearest){showToast(`Historia cercana: ${nearest[fields.title]} · ${nearest[fields.country]}`);openStory(nearest.id)}else showToast('No hay relatos registrados cerca de este punto todavía.')})
      .onPointHover(s=>{document.body.style.cursor=s?'pointer':'default';if(s)$('coordReadout').textContent=`${s[fields.city] || s[fields.region]} · ${s[fields.country]}`;else $('coordReadout').textContent='PLANETA TIERRA';})
      .polygonsData([]).polygonCapColor(feature=>feature===hoveredPolygon?'rgba(230,205,132,0.88)':countryColor(feature))
      .polygonSideColor(()=>'rgba(38,91,91,0.16)').polygonStrokeColor(()=>'rgba(156,214,194,0.64)')
      .polygonAltitude(0.006).polygonLabel(feature=>`<div style="padding:7px 9px;background:#10252b;color:#f2f2ed;border:1px solid #7fb8a963;font:11px DM Sans,Arial">${safe(feature.properties?.name || 'País')}<br><span style="color:#9aada6">Haz clic para explorar historias</span></div>`)
      .onPolygonHover(feature=>{hoveredPolygon=feature||null;globe.polygonCapColor(d=>d===hoveredPolygon?'rgba(230,205,132,0.88)':countryColor(d));document.body.style.cursor=feature?'pointer':'default';if(feature)$('coordReadout').textContent=feature.properties?.name || 'EXPLORAR REGIÓN';else $('coordReadout').textContent='PLANETA TIERRA';})
      .onPolygonClick((feature,event,coords)=>openMapSelection(feature,coords));
    globe.controls().autoRotate = true;
    globe.controls().autoRotateSpeed = 0.35;
    globe.controls().enabled = true;
    globe.controls().enableRotate = true;
    globe.controls().enableZoom = true;
    globe.controls().enableDamping = true;
    globe.pointOfView(homeGlobeView(),900);
    // Reapply rotation after the initial camera transition so it keeps moving
    // even if the first point-of-view animation pauses the controls.
    window.setTimeout(()=>{if(!globe)return;const controls=globe.controls();controls.autoRotate=true;controls.autoRotateSpeed=0.35;controls.update()},1000);
    const resizeGlobe = () => {
      if (globe) globe.width(Math.max(1, stage.clientWidth)).height(Math.max(1, stage.clientHeight));
    };
    if ('ResizeObserver' in window) {
      const observer = new ResizeObserver(resizeGlobe);
      observer.observe(stage);
    } else {
      window.addEventListener('resize', resizeGlobe);
    }
    loadCountryShapes();
    if (window.gsap) gsap.fromTo('#globeViz',{opacity:0},{opacity:1,duration:1.2,delay:.15});
  } catch (error) { globe=null;$('globeStage').classList.remove('globe-ready');$('globeFallback').setAttribute('aria-hidden','false');console.warn('El globo interactivo no pudo iniciarse; se mantiene la vista de respaldo.',error); }
}
function loadExternalScript(src,timeoutMs=6000){
  return new Promise(resolve=>{
    const script=document.createElement('script');let settled=false;
    const finish=loaded=>{if(settled)return;settled=true;clearTimeout(timer);script.onload=null;script.onerror=null;resolve(loaded)};
    const timer=setTimeout(()=>{script.remove();finish(false)},timeoutMs);
    script.onload=()=>finish(true);script.onerror=()=>finish(false);script.src=src;document.head.append(script);
  });
}
async function loadGlobeLibraries(){
  try{
    if(!window.THREE&&!await loadExternalScript('https://unpkg.com/three@0.160.0/build/three.min.js'))return;
    if(typeof window.Globe!=='function'&&!await loadExternalScript('https://unpkg.com/globe.gl@2.32.0/dist/globe.gl.min.js'))return;
    if(typeof window.Globe==='function'&&window.THREE&&!globe)initGlobe();
  }catch(error){console.info('Se mantiene el globo local porque no se pudieron cargar las librerías 3D.',error)}
}
async function loadCountryShapes(){
  try{
    const response=await fetch('https://raw.githubusercontent.com/datasets/geo-countries/main/data/countries.geojson',{signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw new Error(`GeoJSON responded ${response.status}`);
    const geojson=await response.json();
    const countries=(geojson.features||[]).filter(feature=>{
      const geometry=feature.geometry;
      if(!geometry || !['Polygon','MultiPolygon'].includes(geometry.type) || countryName(feature)==='País')return false;
      const firstPosition=geometry.type==='Polygon' ? geometry.coordinates?.[0]?.[0] : geometry.coordinates?.[0]?.[0]?.[0];
      return Number.isFinite(firstPosition?.[0]) && Number.isFinite(firstPosition?.[1]);
    });
    countries.forEach(feature=>{
      feature.properties ||= {};
      feature.properties.name=countryName(feature);
      feature.properties._atlasColor=countryColor(feature);
    });
    if(globe) {
      globe.polygonsData(countries);
      $('globeStage').classList.add('globe-ready');
      $('globeFallback').setAttribute('aria-hidden','true');
    }
  }catch(error){console.warn('No se pudieron cargar las fronteras GeoJSON; el globo texturizado sigue disponible.',error)}
}
function openMapSelection(feature,coords){
  const place=countryName(feature) || 'esta zona';
  const workbookCountry=geoCountryNames[normalizePlace(place)] || place;
  const matches=stories.filter(story=>normalizePlace(story[fields.country])===normalizePlace(workbookCountry));
  if(matches.length){openStory(matches[0].id);return}
  const target=coords&&Number.isFinite(coords.lat)&&Number.isFinite(coords.lng)?nearestStory(coords.lat,coords.lng):null;
  if(target){showToast(`Aún no hay un relato de ${place}. Te mostramos uno cercano de ${target[fields.country]}.`);openStory(target.id);return}
  showToast(`Todavía no hay historias registradas para ${place}.`);
}
function nearestStory(lat,lng){
  if(!stories.length)return null;
  const rad=value=>value*Math.PI/180;
  return stories.reduce((best,story)=>{
    const dLat=rad(story.lat-lat),dLng=rad(story.lon-lng),a=Math.sin(dLat/2)**2+Math.cos(rad(lat))*Math.cos(rad(story.lat))*Math.sin(dLng/2)**2;
    const distance=2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
    return !best||distance<best.distance?{story,distance}:best;
  },null)?.story||null;
}
function openStory(id) {
  const story=stories.find(s=>s.id===Number(id)); if(!story)return;
  activeIndex=filtered.findIndex(s=>s.id===story.id); if(activeIndex<0)activeIndex=stories.findIndex(s=>s.id===story.id);
  $('drawerIndex').textContent=String(story.id).padStart(3,'0'); $('drawerContinent').textContent=story[fields.continent] || 'MUNDO';
  $('drawerCategory').textContent=story[fields.category]; $('drawerEpoch').textContent=story[fields.epoch] || 'Época sin precisar';
  $('drawerTitle').textContent=story[fields.title]; $('drawerPlace').textContent=[story[fields.locality],story[fields.city],story[fields.region],story[fields.country]].filter(Boolean).join(' · ');
  const image=storyImage(story), art=document.querySelector('.drawer-art');
  if(art) art.style.backgroundImage=image ? `linear-gradient(180deg,transparent 45%,#08151add),url('${image}')` : '';
  $('drawerSummary').textContent=story[fields.summary] || 'Este relato forma parte del archivo cultural.';
  $('drawerFull').textContent=story[fields.full] || story[fields.summary] || 'El archivo no incluye el texto completo de este relato.';
  $('drawerDocOrigin').textContent=story[fields.docOrigin] || 'El documento no incluye este apartado.';
  $('drawerDocNarrative').textContent=story[fields.docNarrative] || 'El documento no incluye este apartado.';
  $('drawerDocMeaning').textContent=story[fields.docMeaning] || story[fields.meaning] || 'El documento no incluye este apartado.';
  const details=[['CULTURA',fields.culture],['PERSONAJES',fields.characters],['LUGAR',fields.place],['IDIOMA ORIGINAL',fields.language],['TRADICIONES',fields.traditions],['COSTUMBRES LOCALES',fields.customs]];
  $('drawerDetails').innerHTML=details.map(([label,key])=>`<div class="detail-item"><small>${label}</small><p>${safe(story[key])}</p></div>`).join('');
  $('storyOverlay').classList.add('open'); $('storyOverlay').setAttribute('aria-hidden','false'); document.body.style.overflow='hidden';
  if(window.gsap) gsap.fromTo('.story-drawer',{x:45,opacity:.8},{x:0,opacity:1,duration:.38,ease:'power2.out'});
  if(globe && $('globeStage').classList.contains('globe-ready'))globe.pointOfView({lat:story.lat,lng:story.lon,altitude:1.15},900);
}
function closeStory(){ $('storyOverlay').classList.remove('open');$('storyOverlay').setAttribute('aria-hidden','true');document.body.style.overflow=''; }
function applyFilters(){
  const q=$('searchInput').value.trim().toLocaleLowerCase('es'), continent=$('continentFilter').value, category=$('categoryFilter').value, country=$('countryFilter').value;
  filtered=stories.filter(s=>{
    const matchesRegion=!continent||s[fields.continent]===continent, matchesCategory=!category||s[fields.category]===category, matchesCountry=!country||s[fields.country]===country;
    const haystack=[s[fields.title],s[fields.country],s[fields.region],s[fields.city],s[fields.locality],s[fields.culture],s[fields.summary],s[fields.originalSummary],s[fields.docOrigin],s[fields.docNarrative],s[fields.docMeaning],s[fields.language]].join(' ').toLocaleLowerCase('es');
    return matchesRegion&&matchesCategory&&matchesCountry&&(!q||haystack.includes(q));
  });showAllStories=false;renderList();
  if(globe)globe.pointsData(filtered);
}
function bindEvents(){
  $('searchInput').addEventListener('input',applyFilters);$('searchInput').addEventListener('blur',()=>{if(!$('searchInput').value)$('searchInput').placeholder='Busca una historia, lugar o cultura…'});$('continentFilter').addEventListener('change',applyFilters);$('categoryFilter').addEventListener('change',applyFilters);$('countryFilter').addEventListener('change',applyFilters);
  document.addEventListener('click',event=>{const trigger=event.target.closest('[data-story]');if(trigger&&trigger.dataset.story)openStory(trigger.dataset.story)});
  $('featureGrid').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-story]')){e.preventDefault();openStory(e.target.dataset.story)}});
  $('storyOverlay').addEventListener('click',e=>{if(e.target.closest('[data-close]'))closeStory()});
  $('prevStory').addEventListener('click',()=>stepStory(-1));$('nextStory').addEventListener('click',()=>stepStory(1));
  $('homeGlobe').addEventListener('click',()=>{fallbackZoom=1;const fallback=$('globeFallback')?.querySelector('.fallback-world');if(fallback)fallback.style.setProperty('--fallback-zoom','1');if(globe && globeStage.classList.contains('globe-ready')){globe.controls().autoRotate=true;globe.pointOfView(homeGlobeView(),700)}$('coordReadout').textContent='PLANETA TIERRA';});
  $('zoomIn').addEventListener('click',()=>zoomGlobe(-.35));$('zoomOut').addEventListener('click',()=>zoomGlobe(.35));
  $('centerGlobe').addEventListener('click',()=>{fallbackZoom=1;const fallback=$('globeFallback')?.querySelector('.fallback-world');if(fallback)fallback.style.setProperty('--fallback-zoom','1');if(globe && globeStage.classList.contains('globe-ready')){globe.controls().autoRotate=true;globe.pointOfView(homeGlobeView(),700)}$('coordReadout').textContent='PLANETA TIERRA'});
  const resetFallbackTurn=()=>{fallbackTurn=0;const fallback=$('globeFallback')?.querySelector('.fallback-world');if(fallback)fallback.style.setProperty('--fallback-turn','0deg')};
  $('homeGlobe').addEventListener('click',resetFallbackTurn);$('centerGlobe').addEventListener('click',resetFallbackTurn);
  const globeStage=$('globeStage');
  globeStage.addEventListener('pointerdown',event=>{if(globeStage.classList.contains('globe-ready')||event.button!==0||event.target.closest('button'))return;fallbackDrag={pointerId:event.pointerId,x:event.clientX};globeStage.setPointerCapture(event.pointerId);globeStage.classList.add('dragging-globe')});
  globeStage.addEventListener('pointermove',event=>{if(!fallbackDrag||event.pointerId!==fallbackDrag.pointerId)return;fallbackTurn+=(event.clientX-fallbackDrag.x)*.65;fallbackDrag.x=event.clientX;$('globeFallback').querySelector('.fallback-world').style.setProperty('--fallback-turn',`${fallbackTurn}deg`)});
  const stopFallbackDrag=event=>{if(fallbackDrag&&event.pointerId===fallbackDrag.pointerId){fallbackDrag=null;globeStage.classList.remove('dragging-globe')}};
  globeStage.addEventListener('pointerup',stopFallbackDrag);globeStage.addEventListener('pointercancel',stopFallbackDrag);
  $('focusSearch').addEventListener('click',()=>$('searchInput').focus());
  $('countryLegend').addEventListener('click',()=>{if(globe && globeStage.classList.contains('globe-ready'))globe.pointOfView(homeGlobeView(12),650);showToast('Haz clic en el contorno de un país para abrir sus historias.')});
  document.querySelectorAll('.legend-item[data-category]').forEach(button=>button.addEventListener('click',()=>{$('categoryFilter').value=button.dataset.category;applyFilters();document.querySelector('#globeStage').scrollIntoView({behavior:'smooth',block:'center'})}));
  document.querySelectorAll('[data-stat-action]').forEach(card=>{
    const activate=()=>handleStatAction(card.dataset.statAction);
    card.addEventListener('click',activate);card.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();activate()}});
  });
  $('allStories').addEventListener('click',()=>{showAllStories=!showAllStories;renderList();if(showAllStories)$('storyList').scrollTop=0});
  $('aboutBtn').addEventListener('click',()=>showToast('Atlas cultural ESPE · Archivo inicial elaborado a partir de datos mundial.xlsx.'));
  $('enrollmentForm').addEventListener('submit',saveRegistration);
  $('registrantList').addEventListener('click',event=>{const button=event.target.closest('[data-remove-registration]');if(button)removeRegistration(button.dataset.removeRegistration)});
  renderRegistrations();
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeStory();if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('searchInput').focus()}});
}
function readRegistrations(){try{const saved=JSON.parse(localStorage.getItem(registrationStorageKey)||'[]');return Array.isArray(saved)?saved.filter(item=>item&&typeof item.givenNames==='string'&&typeof item.familyNames==='string'):[]}catch(error){console.warn('No se pudieron leer las inscripciones guardadas.',error);return[]}}
function renderRegistrations(){const registrations=readRegistrations(),list=$('registrantList');list.replaceChildren();registrations.forEach(item=>{const row=document.createElement('li'),name=document.createElement('span'),remove=document.createElement('button');name.textContent=`${item.givenNames} ${item.familyNames}`;remove.type='button';remove.textContent='Quitar';remove.setAttribute('aria-label',`Quitar inscripción de ${name.textContent}`);remove.dataset.removeRegistration=item.id;row.append(name,remove);list.append(row)});$('registrationCount').textContent=registrations.length;$('emptyRegistrations').hidden=registrations.length>0;}
function saveRegistration(event){event.preventDefault();const givenNames=$('givenNames').value.trim().replace(/\s+/g,' '),familyNames=$('familyNames').value.trim().replace(/\s+/g,' '),feedback=$('registrationFeedback');if(!givenNames||!familyNames){feedback.textContent='Escribe tus nombres y apellidos para continuar.';return}const registrations=readRegistrations(),key=name=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim(),duplicate=registrations.some(item=>key(`${item.givenNames} ${item.familyNames}`)===key(`${givenNames} ${familyNames}`));if(duplicate){feedback.textContent='Ese nombre ya aparece inscrito en este navegador.';return}registrations.push({id:`${Date.now()}-${Math.random().toString(36).slice(2,8)}`,givenNames,familyNames});try{localStorage.setItem(registrationStorageKey,JSON.stringify(registrations));$('enrollmentForm').reset();feedback.textContent='Inscripción guardada en este navegador.';renderRegistrations()}catch(error){feedback.textContent='No se pudo guardar la inscripción. Revisa el espacio disponible en el navegador.';console.error('No se pudo guardar la inscripción.',error)}}
function removeRegistration(id){const registrations=readRegistrations().filter(item=>item.id!==id);try{localStorage.setItem(registrationStorageKey,JSON.stringify(registrations));renderRegistrations();$('registrationFeedback').textContent='Inscripción quitada de este navegador.'}catch(error){$('registrationFeedback').textContent='No se pudo actualizar la lista.';console.error(error)}}
function handleStatAction(action){
  if(action==='stories'){
    $('searchInput').value='';$('continentFilter').value='';$('categoryFilter').value='';$('countryFilter').value='';
    showAllStories=true;applyFilters();showAllStories=true;renderList();$('storyList').scrollTop=0;
    $('globeStage').scrollIntoView({behavior:'smooth',block:'center'});showToast('Mostrando todas las historias del archivo.');return;
  }
  $('globeStage').scrollIntoView({behavior:'smooth',block:'center'});
  if(action==='countries'){$('searchInput').value='';$('continentFilter').value='';$('categoryFilter').value='';$('countryFilter').value='';applyFilters();$('countryFilter').focus();showToast('Elige un país o región en el filtro del explorador.');return;}
  const isCulture=action==='cultures';
  $('searchInput').value='';$('continentFilter').value='';$('categoryFilter').value='';$('countryFilter').value='';applyFilters();
  $('searchInput').placeholder=isCulture?'Busca una cultura (por ejemplo, Kichwa)…':'Busca un idioma (por ejemplo, Quechua)…';
  $('searchInput').focus();showToast(isCulture?'Escribe una cultura en el buscador.':'Escribe un idioma en el buscador.');
}
function stepStory(direction){const pool=filtered.length?filtered:stories;if(!pool.length)return;activeIndex=(activeIndex+direction+pool.length)%pool.length;openStory(pool[activeIndex].id)}
function zoomGlobe(delta){if(!globe || !$('globeStage').classList.contains('globe-ready')){fallbackZoom=Math.max(.75,Math.min(1.5,fallbackZoom-delta*.7));const fallback=$('globeFallback')?.querySelector('.fallback-world');if(fallback)fallback.style.setProperty('--fallback-zoom',fallbackZoom);return}const current=globe.pointOfView();globe.pointOfView({altitude:Math.max(.75,Math.min(5.5,current.altitude+delta))},450)}
function showToast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3000)}
start();
