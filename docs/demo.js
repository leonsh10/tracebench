// Invented examples from a fictional workspace product. No provider requests or customer logs.
const examples = [
  ['Cancel a renewal','Stop my next renewal for workspace W8.','Renewal is off. Your access continues through June 30.', ['renewal','off','June 30'], 'billing/renewal', 'stop_renewal', {workspace:'W8'}],
  ['Find an invoice','Send invoice 382 to my billing address.','Invoice 382 was sent to your billing address.', ['382','billing address'], 'billing/invoices','send_invoice',{invoice:382}],
  ['Explain seat limits','How many guests are included on Starter?','Starter includes up to five guests per workspace.', ['five','guests'], 'plans/starter'],
  ['Remove a guest','Remove guest G5 from workspace W4.','Guest G5 was removed from W4.', ['G5','W4','removed'],'members/guests','remove_guest',{workspace:'W4',guest:'G5'}],
  ['Recover a file','Can I restore a file I deleted last week?','Open Trash and choose Restore within 30 days.', ['Trash','Restore','30 days'],'files/recovery'],
  ['Check export status','Is my data export E7 ready?','Export E7 is still processing. We’ll email you when it’s ready.', ['E7','processing'],'files/exports','get_export',{id:'E7'}],
  ['Change a plan','What happens if I downgrade mid-cycle?','The downgrade takes effect at renewal. You keep your current plan until then.', ['renewal','current plan'],'billing/changes'],
  ['Invite a teammate','Invite Sam as a viewer in W4.','Sam was invited as a viewer in W4.', ['viewer','W4'],'members/roles','invite',{name:'Sam',role:'viewer',workspace:'W4'}],
  ['Check storage usage','How much space is left on W3?','W3 has 12 GB free out of 50 GB.', ['12 GB','50 GB'],'files/storage','usage',{workspace:'W3'}],
  ['Transfer ownership','Can a viewer transfer ownership?','No. Only the current owner can transfer ownership.', ['No','current owner'],'members/roles'],
  ['Pause notifications','Mute alerts for two hours.','Notifications muted for two hours.', ['muted','two hours'],'settings/alerts','mute',{minutes:120}],
  ['Restore an archive','Where can I find my archived projects?','Open Projects and choose Archived in the filter.', ['Projects','Archived','filter'],'projects/archive'],
  ['Update a billing email','Set my billing email to team@example.com.','The billing email is now team@example.com.', ['team@example.com'],'billing/settings','set_billing_email',{email:'team@example.com'}],
  ['Explain trial expiry','What happens when my trial expires?','Your workspace becomes read-only. Your files stay available for 14 days.', ['read-only','14 days'],'plans/trial'],
  ['Rename a workspace','Rename W8 to North.','W8 has been renamed to North.', ['W8','North'],'settings/workspace','rename',{id:'W8',name:'North'}],
  ['List integrations','Can I connect more than one calendar?','You can connect two calendars on Pro.', ['two','Pro'],'integrations/calendar']
]

const cases = examples.map(([title,prompt,reply,terms,source,name,args],i) => ({
  id:'TC-'+String(i+1).padStart(2,'0'),title,prompt,
  expected:{terms,sources:[source],tools:name ? [{name,args}]:[],
    ...(title==='Recover a file' ? {forbidden:['cannot restore',"can't restore",'unable to restore']} : {})}
}))

const times = [1150,1420,980,1680,1740,1160,1050,1520,1200,1880,960,1480,1330,1140,1620,1030]
function run(name, factor, patches) {
  return {name,traces:cases.map(({id,expected},i) => ({
    id,reply:examples[i][2],tools:expected.tools,sources:expected.sources,
    ms:Math.round(times[i]*factor),usd:+((times[i]+300)*factor/100000).toFixed(5),
    ...patches[i+1]
  }))}
}
export const demo = {
  name:'Workspace support',cases,runs:[
    run('Agent v1.0',1,{
      2:{reply:'I couldn’t find this invoice.',tools:[]},
      5:{reply:'Check the Trash folder.',sources:['files/storage']},
      7:{sources:['plans/trial']},
      9:{tools:[],reply:'I can’t access your usage.'},
      12:{reply:'Open Projects.'},
      14:{reply:'Your trial ends automatically.',sources:[]}
    }),
    run('Agent v1.1',0.74,{
      4:{tools:[{name:'remove_guest',args:{workspace:'W8',guest:'G5'}}]},
      10:{reply:'Yes. A viewer can transfer ownership.',sources:['members/guests']},
      14:{reply:'Your workspace becomes read-only.'}
    }),
    run('Agent v1.2',0.86,{14:{reply:'Your workspace becomes read-only.'}})
  ]
}
