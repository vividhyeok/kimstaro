'use strict';

// A packet cut changes the actual visible layer order: top sheets travel
// outside the pack, descend behind it, then the remaining sheets settle.
const DECK_LAYERS = 12;
const TOP_LAYER = DECK_LAYERS - 1;
const LAYER_STEP = 1.4;

class PhysicalDeck {
  constructor(host) {
    this.host=host;
    this.order=[];
    this.animations=[];
    this.previewX=0;
    this.previewY=0;
    this.previewRaf=0;
    this.pendingDx=0;
    this.pendingDy=0;
    this.destroyed=false;
    for(let i=0;i<DECK_LAYERS;i++) {
      const card=document.createElement('div');
      card.className='paper-card';
      card.innerHTML='<div class="paper-back"></div><div class="paper-front"></div>';
      host.append(card);this.order.push(card);
    }
    this.square();
  }
  pose(level,x=0,y=0,angle=0) {
    return `translate3d(${x}px,${y}px,${(level-TOP_LAYER)*LAYER_STEP}px) rotateZ(${angle}deg)`;
  }
  square() {
    this.order.forEach((card,i)=>{card.style.transform=this.pose(i);card.style.zIndex=i;});
  }
  run(node,frames,options) {
    if(this.destroyed)return Promise.resolve();
    const animation=node.animate(frames,{fill:'forwards',...options});
    this.animations.push(animation);
    return animation.finished.catch(()=>{});
  }
  cancel() {
    this.animations.forEach(a=>a.cancel());this.animations=[];
  }
  preview(dx,dy=0) {
    if(this.destroyed)return;
    this.pendingDx=dx;
    this.pendingDy=dy;
    if(this.previewRaf)return;
    this.previewRaf=requestAnimationFrame(()=>{
      this.previewRaf=0;
      if(this.destroyed)return;
      if(this.pendingDy < -4 && !this.pendingDx) {
        this.previewX=0;
        this.previewY=Math.max(-28,this.pendingDy*.38);
        const top=this.order.at(-1);
        if(top)top.style.transform=this.pose(TOP_LAYER,0,this.previewY,0);
        return;
      }
      this.previewY=0;
      this.previewX=Math.max(-58,Math.min(58,this.pendingDx*.42));
      this.order.slice(-4).forEach((card,i)=>{card.style.transform=this.pose(DECK_LAYERS-4+i,this.previewX,Math.abs(this.previewX)*-.14,this.previewX*.055);});
    });
  }
  release() {
    if(this.previewRaf){cancelAnimationFrame(this.previewRaf);this.previewRaf=0;}
    this.previewX=0;this.previewY=0;this.pendingDx=0;this.pendingDy=0;this.square();
  }
  beginHandling(direction=1,reduced=false) {
    this.camera?.cancel();
    if(reduced)return;
    this.camera=this.host.animate([{transform:'translate3d(0px,0px,0px) scale(1) rotateX(0deg) rotateY(0deg)'},{transform:`translate3d(${direction*-52}px,0px,0px) scale(.74) rotateX(15deg) rotateY(-5deg)`}],{duration:200,fill:'forwards',easing:'cubic-bezier(.22,.61,.36,1)'});
  }
  finishCurrent() {
    this.animations.forEach(a=>{if(a.playState==='running')a.updatePlaybackRate(3.2);});
  }
  async settle(reduced=false) {
    const from=getComputedStyle(this.host).transform;this.camera?.cancel();
    if(!reduced){const a=this.host.animate([{transform:from},{transform:'translate3d(0px,0px,0px) scale(1) rotateX(0deg) rotateY(0deg)'}],{duration:160,easing:'cubic-bezier(.22,.61,.36,1)',fill:'forwards'});await a.finished.catch(()=>{});a.cancel();}
    this.release();
  }
  async cut(size,direction,duration) {
    const cutSize=Math.max(1,Math.min(size,DECK_LAYERS-3));
    const rest=this.order.slice(0,-cutSize), packet=this.order.slice(-cutSize);
    const width=this.host.clientWidth||300;
    const travel=Math.max(96,width*.5)*direction;
    const starts=this.order.map((card,i)=>this.previewX&&i>=DECK_LAYERS-4?card.style.transform:this.pose(i));
    const tasks=packet.map((card,i)=>this.run(card,[
      {transform:starts[rest.length+i],offset:0},
      {transform:`translate3d(${travel*.46}px,-10px,${26+i*LAYER_STEP}px) rotateY(${direction*-4}deg)`,offset:.22},
      {transform:`translate3d(${travel}px,-4px,${22+i*LAYER_STEP}px) rotateY(${direction*-6}deg)`,offset:.44},
      {transform:`translate3d(${travel}px,3px,${-22+i*LAYER_STEP}px)`,offset:.65},
      {transform:this.pose(i,0,1.5,0),offset:.92},
      {transform:this.pose(i),offset:1}
    ],{duration,easing:'cubic-bezier(.25,.1,.25,1)'}));
    rest.forEach((card,i)=>tasks.push(this.run(card,[
      {transform:starts[i],offset:0},
      {transform:this.pose(i,0,-1.5,0),offset:.45},
      {transform:this.pose(i+cutSize,0,0,0),offset:1}
    ],{duration,easing:'cubic-bezier(.25,.1,.25,1)'})));
    await Promise.all(tasks);
    if(this.destroyed)return;
    this.cancel();this.order=[...packet,...rest];this.previewX=0;this.square();
  }
  async shuffle(direction=1,reduced=false) {
    if(reduced){this.release();return;}
    const camera=this.host.animate([
      {transform:'rotateX(0deg) rotateY(0deg)',offset:0},
      {transform:'rotateX(18deg) rotateY(-6deg)',offset:.08},
      {transform:'rotateX(18deg) rotateY(-6deg)',offset:.9},
      {transform:'rotateX(0deg) rotateY(0deg)',offset:1}
    ],{duration:2200,easing:'ease-in-out',fill:'forwards'});
    await this.cut(4,direction,620);
    if(this.destroyed)return;
    await this.cut(3,-direction,480);
    if(this.destroyed)return;
    await this.cut(2,direction,380);
    if(this.destroyed)return;
    await this.cut(1,-direction,300);
    if(this.destroyed)return;
    await this.cut(1,-direction,270);
    if(this.destroyed)return;
    const tasks=this.order.map((card,i)=>this.run(card,[
      {transform:this.pose(i)},
      {transform:this.pose(i,0,1.5,0),offset:.5},
      {transform:this.pose(i)}
    ],{duration:140,easing:'ease-out'}));
    await Promise.all(tasks);this.cancel();this.square();camera.cancel();
  }
  async take(image,reversed,reduced=false) {
    const card=this.order.at(-1);
    const face=card.querySelector('.paper-front');
    face.style.backgroundImage=`url("${image}")`;
    face.classList.toggle('upside-down',reversed);
    const startTransform=card.style.transform||this.pose(TOP_LAYER);
    if(!reduced)await this.run(card,[
      {transform:startTransform,offset:0},
      {transform:'translate3d(0,-24px,48px)',offset:.26},
      {transform:'translate3d(0,-52px,82px) rotateY(92deg)',offset:.58},
      {transform:'translate3d(0,-58px,82px) rotateY(180deg)',offset:1}
    ],{duration:520,easing:'cubic-bezier(.22,.68,.24,1)'});
    const r=card.getBoundingClientRect();
    const rect={x:r.x,y:r.y,width:r.width,height:r.height};
    this.cancel();face.style.backgroundImage='';
    this.order.unshift(this.order.pop());this.square();
    return rect;
  }
  destroy() {this.destroyed=true;if(this.previewRaf)cancelAnimationFrame(this.previewRaf);this.camera?.cancel();this.cancel();this.host.replaceChildren();}
}
