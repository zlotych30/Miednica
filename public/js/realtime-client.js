// Opt-in only: no connection until start() is explicitly called.
(function(global){
  "use strict";
  const topics = new Set(["radio","chat","header-announcements","boss-week","discord-events"]);
  function createClient({onInvalidate=()=>{},onAvailability=()=>{}}={}){
    let socket=null,timer=null,active=false,attempt=0,available=false;
    function report(value){
      if(available===value)return;
      available=value;
      try{onAvailability(value);}catch{}
    }
    function retry(){
      if(!active||timer!==null)return;
      const delay=Math.min(30000,1000*2**Math.min(attempt++,5));
      timer=global.setTimeout(()=>{timer=null;connect();},delay*(0.8+Math.random()*0.2));
    }
    function connect(){
      if(!active||socket)return;
      try{
        const url=new URL("/api/realtime",global.location.href);
        url.protocol=url.protocol==="https:"?"wss:":"ws:";
        const current=new global.WebSocket(url.href);
        socket=current;
        current.onopen=()=>{
          if(socket!==current||!active)return;
          report(true);
          // Reconcile changes missed while disconnected.
          for(const topic of topics){try{onInvalidate(topic);}catch{}}
        };
        current.onmessage=event=>{
          if(socket!==current||!active||typeof event.data!=="string"||event.data.length>256)return;
          try{
            const m=JSON.parse(event.data);
            if(m&&Object.keys(m).length===3&&m.version===1&&m.type==="invalidate"&&topics.has(m.topic)){
              attempt=0;
              onInvalidate(m.topic);
            }
          }catch{}
        };
        current.onclose=()=>{
          if(socket!==current)return;
          socket=null;report(false);retry();
        };
        current.onerror=()=>{if(socket===current){try{current.close();}catch{}}};
      }catch{report(false);retry();}
    }
    return {
      start(){if(active)return;active=true;attempt=0;connect();},
      stop(){active=false;if(timer!==null){global.clearTimeout(timer);timer=null;}
        const old=socket;socket=null;report(false);if(old){try{old.close();}catch{}}},
      isAvailable(){return available;}
    };
  }
  global.OSRS_REALTIME=Object.freeze({createClient});
})(window);
