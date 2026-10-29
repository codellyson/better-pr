// Portraits for the tricksters a tale can name in its `cast`.
export const PORTRAITS = {
  ijapa: { src: '/cast/ijapa.jpg', name: 'Ìjàpá' },
  ananse: { src: '/cast/ananse.jpg', name: 'Kwaku Ananse' },
  mbe: { src: '/cast/mbe.jpg', name: 'Mbe' },
  sungura: { src: '/cast/sungura.jpg', name: 'Sungura' },
};

export const castOf = (tale) => (tale?.cast || []).filter(id => PORTRAITS[id]);
