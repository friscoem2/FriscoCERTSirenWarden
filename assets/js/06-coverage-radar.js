function toggleCoverageMode(){
  coverageMode = !coverageMode;
  const btn    = document.getElementById('coverage-btn');
  const banner = document.getElementById('coverage-banner');

  btn.classList.toggle('active', coverageMode);
  banner.classList.toggle('visible', coverageMode);

  if(coverageMode){
    // Clear any open individual circles first
    Object.keys(activeCircles).forEach(id => clearCircle(id));
    // Close any open popups
    if(map) map.closePopup();
    showAllCoverageCircles();
    // Disable interaction via CSS only — don't touch Leaflet event system
    Object.values(markerRegistry).forEach(({marker}) => {
      const el = marker.getElement();
      if(el) el.style.pointerEvents = 'none';
    });
  } else {
    hideAllCoverageCircles();
    // Clear any stale individual circles that may have leaked in
    Object.keys(activeCircles).forEach(id => clearCircle(id));
    // Re-enable interaction — CSS only, Leaflet events were never removed
    Object.values(markerRegistry).forEach(({marker}) => {
      const el = marker.getElement();
      if(el) el.style.pointerEvents = '';
    });
  }
}

function showAllCoverageCircles(){
  hideAllCoverageCircles(); // clear any existing first
  allSirens.forEach(siren => {
    if(isNaN(siren.lat) || isNaN(siren.lng)) return;
    const color = sirenColor(siren);
    const circle = L.circle([siren.lat, siren.lng], {
      radius: 1609.34,
      color: '#8b5cf6',
      fillColor: '#8b5cf6',
      fillOpacity: 0.06,
      weight: 1.5,
      dashArray: '6 6',
      opacity: 0.55
    }).addTo(map);
    coverageLayers.push(circle);
  });
}

function hideAllCoverageCircles(){
  coverageLayers.forEach(l => { if(map.hasLayer(l)) map.removeLayer(l); });
  coverageLayers = [];
}

