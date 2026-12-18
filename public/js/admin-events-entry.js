'use strict';
(()=>{
 const trigger=document.getElementById('bwAdminTrigger');
 const form=document.getElementById('bwAdminLogin');
 const password=document.getElementById('bwAdminPassword');
 const link=document.getElementById('bwDiscordEventsLink');
 const status=document.getElementById('bwAdminStatus');
 if(!trigger||!form||!password||!link||!status)return;
 function authorized(){
   form.hidden=true;
   trigger.hidden=true;
   link.hidden=false;
   status.textContent='Administrator zalogowany.';
 }
 trigger.addEventListener('click',()=>{
   form.hidden=!form.hidden;
   if(!form.hidden)password.focus();
 });
 form.addEventListener('submit',async event=>{
   event.preventDefault();
   const value=password.value;
   if(!value){status.textContent='Wpisz hasło administratora.';return}
   status.textContent='Sprawdzam hasło…';
   try{
     const response=await fetch('/api/admin/login',{
       method:'POST',
       credentials:'same-origin',
       headers:{'Content-Type':'application/json'},
       body:JSON.stringify({password:value})
     });
     const body=await response.json().catch(()=>({}));
     password.value='';
     if(!response.ok){status.textContent=body.error||'Nieprawidłowe hasło.';return}
     authorized();
   }catch{
     status.textContent='Nie udało się połączyć z serwerem.';
   }
 });
 fetch('/api/admin/trees',{credentials:'same-origin'}).then(response=>{
   if(response.ok)authorized();
 }).catch(()=>{});
})();