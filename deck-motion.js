'use strict';

// A packet cut changes the actual visible layer order: top sheets travel
// outside the pack, descend behind it, then the remaining sheets settle.
class PhysicalDeck {
  constructor(host) {
    this.host=host;
    this.order=[];
    this.animations=[];
    this.previewX=0;
    this.destroyed=false;
    for(let i=0;i<24;i++) {
      const card=document.createElement('div');
      card.className='paper-card';
      card.innerHTML='<div class="paper-back"></div><div class="paper-front"></div><div class="paper-edge"></div>';
      host.append(card);this.order.push(card);
    }
    this.square();
  }
  pose(level,x=0,y=0,angle=0) {
    return `translate3d(${x}px,${y}px,${(level-23)*.8}px) rotateZ(${angle}deg)`;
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
  preview(dx) {
    if(this.destroyed)return;
    this.previewX=Math.max(-62,Math.min(62,dx*.45));
    this.order.slice(-6).forEach((card,i)=>{card.style.transform=this.pose(18+i,this.previewX,Math.abs(this.previewX)*-.16,this.previewX*.065);});
  }
  release() {this.previewX=0;this.square();}
  beginHandling(direction=1,reduced=false) {
    this.camera?.cancel();
    if(reduced)return;
    this.camera=this.host.animate([{transform:'translateX(0px) scale(1) rotateX(0deg) rotateY(0deg)'},{transform:`translateX(${direction*-56}px) scale(.72) rotateX(16deg) rotateY(-6deg)`}],{duration:230,fill:'forwards',easing:'ease-out'});
  }
  finishCurrent() {
    this.animations.forEach(a=>{if(a.playState==='running')a.updatePlaybackRate(3.5);});
  }
  async settle(reduced=false) {
    const from=getComputedStyle(this.host).transform;this.camera?.cancel();
    if(!reduced){const a=this.host.animate([{transform:from},{transform:'rotateX(0deg) rotateY(0deg)'}],{duration:150,easing:'ease-out',fill:'forwards'});await a.finished.catch(()=>{});a.cancel();}
    this.release();
  }
  async cut(size,direction,duration) {
    const rest=this.order.slice(0,-size), packet=this.order.slice(-size);
    const width=this.host.clientWidth;
    const travel=Math.max(100,width*.52)*direction;
    const starts=new Map(this.order.map(card=>[card,getComputedStyle(card).transform]));
    const tasks=packet.map((card,i)=>this.run(card,[
      {transform:starts.get(card),offset:0},
      {transform:`translate3d(${travel*.44}px,-12px,${42+i*.8}px) rotateY(${direction*-4}deg)`,offset:.2},
      {transform:`translate3d(${travel}px,-6px,${36+i*.8}px) rotateY(${direction*-7}deg)`,offset:.43},
      {transform:`translate3d(${travel}px,4px,${-30+i*.8}px)`,offset:.64},
      {transform:this.pose(i,0,2,0),offset:.93},
      {transform:this.pose(i),offset:1}
    ],{duration,easing:'cubic-bezier(.3,.02,.3,1)'}));
    rest.forEach((card,i)=>tasks.push(this.run(card,[
      {transform:starts.get(card),offset:0},
      {transform:this.pose(i,0,-2,0),offset:.45},
      {transform:this.pose(i+size,0,0,0),offset:1}
    ],{duration,easing:'cubic-bezier(.3,.02,.3,1)'})));
    await Promise.all(tasks);
    if(this.destroyed)return;
    this.cancel();this.order=[...packet,...rest];this.previewX=0;this.square();
  }
  async shuffle(direction=1,reduced=false) {
    if(reduced){this.release();return;}
    const camera=this.host.animate([
      {transform:'rotateX(0deg) rotateY(0deg)',offset:0},
      {transform:'rotateX(20deg) rotateY(-8deg)',offset:.08},
      {transform:'rotateX(20deg) rotateY(-8deg)',offset:.9},
      {transform:'rotateX(0deg) rotateY(0deg)',offset:1}
    ],{duration:2490,easing:'ease-in-out',fill:'forwards'});
    // First a visible packet cut, then quicker overhand cuts and single-card
    // passes. Pauses coincide with the square-up, rather than arbitrary spins.
    await this.cut(8,direction,720);
    if(this.destroyed)return;
    await this.cut(6,-direction,560);
    if(this.destroyed)return;
    await this.cut(3,direction,430);
    if(this.destroyed)return;
    await this.cut(1,-direction,330);
    if(this.destroyed)return;
    await this.cut(1,-direction,300);
    if(this.destroyed)return;
    const tasks=this.order.map((card,i)=>this.run(card,[
      {transform:this.pose(i)},
      {transform:this.pose(i,0,1.5,0),offset:.5},
      {transform:this.pose(i)}
    ],{duration:150,easing:'ease-out'}));
    await Promise.all(tasks);this.cancel();this.square();camera.cancel();
  }
  async take(image,reversed,reduced=false) {
    const card=this.order.at(-1);
    const face=card.querySelector('.paper-front');
    face.style.backgroundImage=`url("${image}")`;
    face.classList.toggle('upside-down',reversed);
    if(!reduced)await this.run(card,[
      {transform:getComputedStyle(card).transform,offset:0},
      {transform:'translate3d(0,-28px,64px)',offset:.25},
      {transform:'translate3d(0,-60px,100px) rotateY(92deg)',offset:.58},
      {transform:'translate3d(0,-65px,100px) rotateY(180deg)',offset:1}
    ],{duration:670,easing:'cubic-bezier(.2,.65,.25,1)'});
    const r=card.getBoundingClientRect();
    const rect={x:r.x,y:r.y,width:r.width,height:r.height};
    this.cancel();face.style.backgroundImage='';
    this.order.unshift(this.order.pop());this.square();
    return rect;
  }
  destroy() {this.destroyed=true;this.camera?.cancel();this.cancel();this.host.replaceChildren();}
}
