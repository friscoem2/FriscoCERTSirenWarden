(function(root,factory){
  const api = factory();
  if(typeof module === 'object' && module.exports) module.exports = api;
  else root.CertAchievements = api;
})(typeof globalThis !== 'undefined' ? globalThis : this,function(){
  const tiers = ['bronze','silver','gold','diamond'];
  const number = value => Math.max(0,Number(value) || 0);
  const clamp = value => Math.max(0,Math.min(100,number(value)));
  const title = value => String(value || '').replace(/^./,c => c.toUpperCase());
  function targets(badge){
    return tiers.map(tier => ({ tier,value:Number(badge.thresholds?.[tier]) }))
      .filter(t => badge.thresholds?.[t.tier] != null && Number.isFinite(t.value) && t.value >= 0);
  }
  function badgeProgress(badge){
    const value = number(badge.value);
    const levels = targets(badge);
    const next = levels.find(t => t.value > value);
    const floor = levels.filter(t => t.value <= value).at(-1)?.value || 0;
    return { percent:next ? clamp((value-floor)/Math.max(1,next.value-floor)*100) : 100,
      value,target:next?.value ?? null,label:next ? 'to '+title(next.tier) : 'All tiers complete' };
  }
  function badgeStages(before,after){
    const stages = [], levels = targets(after);
    let value = number(before.value);
    for(const level of levels.filter(t => t.value > value && t.value <= number(after.value))){
      const floor = levels.filter(t => t.value < level.value).at(-1)?.value || 0;
      stages.push({ from:clamp((value-floor)/Math.max(1,level.value-floor)*100),to:100,
        fromValue:value,toValue:level.value,target:level.value,label:title(level.tier)+' unlocked' });
      value = level.value;
    }
    const final = badgeProgress(after);
    const old = badgeProgress({ ...after,value });
    stages.push({ from:stages.length ? 0 : old.percent,to:final.percent,fromValue:value,toValue:final.value,target:final.target,label:final.label });
    return stages;
  }
  function rankProgress(profile){
    const total = number(profile.totalSignups);
    const target = number(profile.rankTarget);
    const next = String(profile.nextRank || '').trim();
    const hasNext = next && next.toLowerCase() !== 'null' && target > total;
    return { percent:hasNext ? clamp(total/target*100) : 100,value:total,target:hasNext ? target : null,
      label:hasNext ? 'to '+next : 'Current rank complete' };
  }
  function eventsFor(transition){
    const { before,after } = transition || {};
    if(!before || !after || before.profileId !== after.profileId) return [];
    const events = [];
    const previous = new Map((before.badges || []).map(b => [b.name,b]));
    for(const badge of after.badges || []){
      const old = previous.get(badge.name) || { ...badge,unlocked:false,tier:'locked',value:0 };
      const firstLogin = transition.action === 'login' && transition.firstLogin &&
        badge.name === 'CERT-ified Awesome' && !before.firstLogin && Boolean(after.firstLogin);
      if(badge.type === 'milestone'){
        if(firstLogin || (!old.unlocked && badge.unlocked)) events.push({
          type:'badge-earned',badge,before:old,after:badge,stages:[{ from:0,to:100,fromValue:0,toValue:1,target:null,label:'Yours to keep' }],
        });
      } else if(number(badge.value) > number(old.value) || (badge.unlocked && !old.unlocked)){
        const upgraded = tiers.indexOf(badge.tier) > tiers.indexOf(old.tier);
        events.push({ type:upgraded ? 'badge-tier':'badge-progress',badge,before:old,after:badge,stages:badgeStages(old,badge) });
      }
    }
    const rankUp = before.rankName !== after.rankName && number(after.totalSignups) >= number(before.totalSignups);
    if(transition.action === 'signup' && (number(after.totalSignups) > number(before.totalSignups) || rankUp || events.length)){
      const start = rankProgress(before),end = rankProgress(after);
      const stages = [];
      if(rankUp && start.target && end.value >= start.target) stages.push({
        from:start.percent,to:100,fromValue:start.value,toValue:start.target,target:start.target,label:after.rankName+' unlocked',
      });
      stages.push({ from:stages.length ? 0 : start.percent,to:end.percent,fromValue:start.value,toValue:end.value,target:end.target,label:end.label });
      events.push({ type:rankUp ? 'rank-up':'rank-progress',before,after,stages });
    }
    return events;
  }
  function ready(profile,expected = {}){
    return Boolean(profile) && Object.entries(expected).every(([key,value]) =>
      key === 'firstLogin' ? Boolean(profile.firstLogin) : Number(profile[key]) >= Number(value));
  }
  function fingerprint(profile){
    return JSON.stringify(profile && { firstLogin:profile.firstLogin,totalSignups:profile.totalSignups,reportsSubmitted:profile.reportsSubmitted,
      rankName:profile.rankName,nextRank:profile.nextRank,rankTarget:profile.rankTarget,
      badges:profile.badges?.map(b => [b.name,b.value,b.tier,b.unlocked]) });
  }
  return { eventsFor,badgeProgress,rankProgress,ready,fingerprint,title };
});
