// A cartoon fox drawn the way the guide tells Claude to: parts back to front (new_layers), then clipped shading.
// viewBox 0 0 1000 1000, placed at width 1800 on a 2048 canvas.
'use strict';
const INK = '#2a1f2d', OR = '#f28a3a', CREAM = '#fff1dc', BROWN = '#4a2f25';
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">${body}</svg>`;
const st = `stroke="${INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"`;

const PARTS = [
  ['Tail', svg(`<path d="M560 770 C700 810 880 730 905 560 C920 450 860 375 800 395 C840 470 822 560 762 612 C700 664 620 690 560 700 Z" fill="${OR}" ${st}/>
    <path d="M800 395 C860 375 920 450 905 560 C885 520 852 472 812 458 C818 432 812 410 800 395 Z" fill="${CREAM}" ${st}/>`)],
  ['Body', svg(`<path d="M405 555 C325 620 318 770 362 835 C392 885 608 885 638 835 C682 770 675 620 595 555 Z" fill="${OR}" ${st}/>
    <path d="M500 620 C430 640 418 760 440 820 C470 850 530 850 560 820 C582 760 570 640 500 620 Z" fill="${CREAM}" stroke="${INK}" stroke-width="4" data-pressure="swell"/>`)],
  ['Feet', svg(`<ellipse cx="425" cy="862" rx="62" ry="30" fill="${BROWN}" ${st}/><ellipse cx="575" cy="862" rx="62" ry="30" fill="${BROWN}" ${st}/>
    <path d="M405 868 L410 880 M430 870 L433 884" fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width="3"/>`)],
  ['Arms', svg(`<path d="M402 628 C356 690 362 762 410 792 C442 808 460 782 446 760 C426 722 432 684 455 650 Z" fill="${OR}" ${st}/>
    <path d="M600 630 C672 590 712 510 712 448 C712 420 760 412 766 440 C774 526 722 612 645 672 Z" fill="${OR}" ${st}/>
    <circle cx="740" cy="420" r="34" fill="${BROWN}" ${st}/><circle cx="420" cy="790" r="26" fill="${BROWN}" ${st}/>`)],
  ['Ears', svg(`<path d="M335 340 C300 240 318 158 345 118 C392 160 432 222 446 285 Z" fill="${OR}" ${st}/><path d="M665 340 C700 240 682 158 655 118 C608 160 568 222 554 285 Z" fill="${OR}" ${st}/>
    <path d="M352 300 C338 236 346 186 357 165 C385 196 405 232 414 270 Z" fill="${BROWN}"/><path d="M648 300 C662 236 654 186 643 165 C615 196 595 232 586 270 Z" fill="${BROWN}"/>`)],
  ['Head', svg(`<path d="M298 385 C298 272 400 232 500 232 C600 232 702 272 702 385 C702 450 672 500 628 535 L650 548 L606 556 L614 572 L560 572 C530 584 470 584 440 572 L386 572 L394 556 L350 548 L372 535 C328 500 298 450 298 385 Z" fill="${OR}" ${st}/>
    <path d="M330 425 C385 442 442 470 500 502 C558 470 615 442 670 425 C664 500 604 560 540 572 C515 578 485 578 460 572 C396 560 336 500 330 425 Z" fill="${CREAM}"/>
    <path d="M330 425 C385 442 442 470 500 502 C558 470 615 442 670 425" fill="none" stroke="${INK}" stroke-width="4" data-pressure="swell"/>`)],
  ['Face', svg(`<ellipse cx="420" cy="398" rx="33" ry="44" fill="${INK}"/><ellipse cx="580" cy="398" rx="33" ry="44" fill="${INK}"/>
    <circle cx="432" cy="383" r="12" fill="#fff"/><circle cx="592" cy="383" r="12" fill="#fff"/><circle cx="410" cy="417" r="5" fill="#fff"/><circle cx="570" cy="417" r="5" fill="#fff"/>
    <path d="M388 338 C404 326 428 324 446 332" fill="none" ${st} data-pressure="start"/><path d="M612 338 C596 326 572 324 554 332" fill="none" ${st} data-pressure="start"/>
    <path d="M477 482 C486 470 514 470 523 482 C521 497 509 505 500 507 C491 505 479 497 477 482 Z" fill="${INK}"/>
    <path d="M466 526 C482 544 496 540 500 527 C504 540 518 544 534 526" fill="none" ${st} stroke-width="5"/>`)],
];
// shading, clipped to each part's colour (light from the top-left)
const SHADE = [
  ['Body colour', svg(`<path d="M545 565 C615 610 642 720 612 850 L700 900 L700 540 Z" fill="#8a6fa8"/><path d="M380 820 C450 860 560 860 640 820 L660 900 L360 900 Z" fill="#8a6fa8"/>`)],
  ['Tail colour', svg(`<path d="M560 700 C640 690 720 660 780 600 C800 680 720 770 560 780 Z" fill="#8a6fa8"/>`)],
  ['Head colour', svg(`<path d="M565 240 C645 280 668 380 646 458 C628 520 590 552 545 574 L740 600 L740 220 Z" fill="#8a6fa8"/><path d="M420 575 C470 590 530 590 580 575 L580 610 L420 610 Z" fill="#8a6fa8"/>`)],
];
module.exports = { PARTS, SHADE };
