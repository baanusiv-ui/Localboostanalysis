import React,{useState} from 'react';
import {generateCaptionClientSide} from '../../lib/captionDraft';
import {cardClass,buttonSecondaryClass} from '../ui/primitives';

export function ContentDraft(){
 const [topic,setTopic]=useState('');
 const [text,setText]=useState('');
 return <section className={cardClass+' space-y-3 p-4'} aria-label="Content Studio">
  <h3 className="font-semibold">Content Studio</h3>
  <p>Draft locally from your own details. Verify claims before use. Download before leaving this section.</p>
  <label className="block">Campaign topic<input className="block w-full border p-2" maxLength={300} value={topic} onChange={e=>setTopic(e.target.value)}/></label>
  <button type="button" className={buttonSecondaryClass} disabled={!topic.trim()||!!text.trim()} onClick={()=>setText(generateCaptionClientSide({businessName:'Paanagam',topic,concise:true}))}>Create caption</button>
  <label className="block">Caption draft<textarea className="block w-full border p-2" rows={6} maxLength={2200} value={text} onChange={e=>setText(e.target.value)}/></label>
  <p>{text.length} / 2200 characters. Clear the draft to generate a new caption.</p>
  {text&&<button type="button" className={buttonSecondaryClass} onClick={()=>setText('')}>Clear caption draft</button>}
  {text.trim()&&<a className={buttonSecondaryClass} download="paanagam-caption.txt" href={'data:text/plain;charset=utf-8,'+encodeURIComponent(text.replace(/[\uD800-\uDFFF]/gu,'�'))}>Download caption</a>}
 </section>;
}
