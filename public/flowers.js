// Petal silhouettes, light, midtone, shadow, disk and pollen.
const flowers = {
  Cosmos: [8,'M0 1Q-17-19-12-34L-7-32L-4-37L1-34L6-37L11-33Q17-22 0 1','#ffe6ef','#e66f9a','#92234d','#98441a','#ffcf56',7],
  'Forget-me-not': [5,'M0 2C-6-7-23-12-20-26C-18-37-7-40 0-36C9-41 20-35 20-24C21-12 7-7 0 2','#b8e2ff','#5aabf3','#285ec1','#ffc336','#fff296',6],
  Sunflower: [24,'M0 0Q-9-20-3-30L1-39Q2-32 5-28Q9-22 0 0','#fff485','#ffbb16','#ae4705','#4d291c','#a56025',15],
  Rose: [7,'M-11-8C-24-10-28-28-15-34Q-8-39 0-35C9-39 23-35 21-24Q19-12 5-6Z','#ffb6c5','#d43258','#720e36'],
  Aster: [28,'M0 2C-1-11-8-32-1-37C6-33 3-14 0 2','#f4eaff','#a985e3','#492783','#c47514','#ffdc60',8],
  Lily: [6,'M0 0C-4-11-19-24 1-39C0-31 23-23 0 0','#fffce9','#ffb392','#ab3d35','#8a5a31','#efac38',3]
};

function bloom(name) {
  const [count,path,light,mid,dark,disk,pollen,r] = flowers[name];
  const id = 'petals-' + name;
  let art = `<defs><linearGradient id="${id}" x1=".25" y1="0" x2=".6" y2="1">
    <stop stop-color="${light}"/><stop offset=".45" stop-color="${mid}"/><stop offset=".94" stop-color="${dark}"/>
    </linearGradient></defs>`;
  if (name === 'Rose') {
    // Overlapping cups turn inward toward a tightly furled center.
    for (let ring = 0; ring < 5; ring++) {
      const petals = count - ring;
      art += `<circle r="${31 * .72 ** ring}" fill="${dark}"/>`;
      for (let i = 0; i < petals; i++) {
        art += `<g transform="rotate(${ring * 43 + i * 360 / petals}) scale(${.72 ** ring})">
          <path d="${path}" fill="url(#${id})"/>
          <path d="M-18-31Q-7-40 0-35Q13-39 19-30Q5-35-2-30Q-10-35-18-31" fill="${light}" opacity=".52"/>
          <path d="M-10-9Q8-12 19-28Q16-13 5-6Z" fill="${dark}" opacity=".4"/>
        </g>`;
      }
    }
    return art + `<path d="M-5 2C-7-5 5-7 4-1Q3 3-1 1Q2-3-5 2" fill="${mid}" stroke="${light}" stroke-width=".85"/>`;
  }
  const layers = ['Aster','Sunflower'].includes(name) ? 2 : 1;
  for (let layer = 0; layer < layers; layer++) {
    for (let i = 0; i < count; i++) {
      const angle = 360 * (i + layer * .5) / count + Math.sin(i * 9) * 2;
      const scale = 1 + .05 * Math.cos(i * 5) - layer * .15;
      art += `<g transform="rotate(${angle}) scale(${scale})">
        <path d="${path}" fill="url(#${id})" stroke="${dark}" stroke-opacity=".35" stroke-width=".45"/>
        <path d="M0-4Q-2-18 0-32Q-1-15 2-7" fill="${light}" opacity=".4"/>
        <path d="M0-6Q-3-16-2-27M0-7Q3-17 2-24" stroke="${dark}" stroke-width=".38" opacity=".35" fill="none"/>
      </g>`;
    }
  }
  if (name === 'Forget-me-not') {
    for (let i = 0; i < 5; i++) {
      art += `<path transform="rotate(${i * 72})" d="M-5-4Q-5-9 0-15Q5-9 5-4Z" fill="#fffdf0"/>`;
    }
  }
  art += `<circle r="${r}" fill="${disk}"/>`;
  for (let i = 0; i < r * 5; i++) {
    const distance = Math.sqrt(i / (r * 5)) * r;
    art += `<circle transform="rotate(${i*137.508})" cy="${distance}" r=".85" fill="${pollen}" opacity="${.42 + distance/r * .58}"/>`;
  }
  if (name === 'Lily') for (let i = 0; i < 6; i++) {
    art += `<g transform="rotate(${i*60+24})"><path d="M0 0Q4-6 1-13" stroke="#ffecac" fill="none"/><ellipse cy="-13" cx="1" rx="2.6" ry="1.2" fill="#914427"/></g>`;
  }
  return art;
}

export function setupFlowers(picker, head) {
  // Keep gradients available even when the settings page is hidden.
  const library = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  library.setAttribute('width', '0');
  library.setAttribute('height', '0');
  library.setAttribute('aria-hidden', 'true');
  library.style.position = 'absolute';
  library.innerHTML = '<defs>' + Object.keys(flowers).map(name =>
    `<g id="bloom-${name}">${bloom(name)}</g>`).join('') + '</defs>';
  document.body.prepend(library);
  for (const name of Object.keys(flowers)) {
    const label = document.createElement('label');
    label.innerHTML = `<input type="radio" name="flower" value="${name}">
      <svg aria-hidden="true" viewBox="-42 -42 84 84"><use href="#bloom-${name}"/></svg>${name}`;
    picker.append(label);
  }
  const live = document.createElementNS('http://www.w3.org/2000/svg','use');
  live.setAttribute('x','80');
  live.setAttribute('y','50');
  head.querySelector('.flower-petals').replaceChildren(live);
  return name => {
    const selected = [...picker.elements].find(item => item.value === name) || picker.elements[0];
    selected.checked = true;
    live.setAttribute('href','#bloom-' + selected.value);
  };
}
