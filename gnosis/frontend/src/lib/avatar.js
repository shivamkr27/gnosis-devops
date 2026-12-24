const files=["img_0190d0ab67.jpg","img_07d4c50ba9.jpg","img_08d622dd4b.jpg","img_08d77d25ee.jpg","img_12d8c71d21.jpg","img_169ab3a88e.jpg","img_345a79c963.jpg","img_3963963db5.jpg","img_3cee144c2b.jpg","img_45ff3518ff.jpg","img_55e24fec3d.jpg","img_5718d755a4.jpg","img_5765768359.jpg","img_663c2b8e5a.jpg","img_74cf8ab916.jpg","img_8702984bad.jpg","img_8a34d6db51.jpg","img_8ecfc75fec.jpg","img_8f40a07c3d.jpg","img_9bbcfd43a9.jpg","img_a8107c4a38.jpg","img_a8af34ef4c.jpg","img_b3cd2cfd02.jpg","img_bbd62a9407.jpg","img_be71bde9f0.jpg","img_bf171b0b17.jpg","img_c7cef6d5a2.jpg","img_d491f3141f.jpg","img_dfcbd45566.jpg","img_e355529468.jpg","img_e5ec56193e.jpg","img_e8dd591b48.jpg","img_f99e4d7e09.jpg"];
export function avatar(name){
 let index=0;
 for(const c of String(name||'Gnosis'))index=(index*31+c.charCodeAt(0))%files.length;
 return '/assets/'+files[index];
}
