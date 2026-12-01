/* Shared by the profile picker and the server's accepted avatar list. */
(function(root,factory){
  const choices = factory();
  if(typeof module === 'object' && module.exports) module.exports = choices;
  else root.CertProfileAvatars = choices;
})(typeof globalThis !== 'undefined' ? globalThis : this,function(){
  const categories = [
    { name:'Weather', options:[{ emoji:'🌪️',label:'Tornado' },{ emoji:'⛈️',label:'Thunderstorm with rain' },{ emoji:'🌩️',label:'Lightning' },{ emoji:'🌧️',label:'Rain' }] },
    { name:'Alerts & warnings', options:[{ emoji:'🚨',label:'Siren' },{ emoji:'⚠️',label:'Warning' },{ emoji:'🔊',label:'Speaker' },{ emoji:'📢',label:'Loudspeaker' }] },
    { name:'Comms & navigation', options:[{ emoji:'📻',label:'Radio' },{ emoji:'🛰️',label:'Satellite' },{ emoji:'📍',label:'Map pin' },{ emoji:'🗺️',label:'Map' }] },
    { name:'Gear & tools', options:[{ emoji:'🦺',label:'Safety vest' },{ emoji:'🔦',label:'Flashlight' },{ emoji:'🧯',label:'Fire extinguisher' },{ emoji:'🛠️',label:'Tools' }] },
  ];
  const allowed = new Set(categories.flatMap(category => category.options.map(option => option.emoji)));
  return { categories,isAllowed:value => typeof value === 'string' && allowed.has(value) };
});
