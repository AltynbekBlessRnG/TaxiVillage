import type { StyleSpecification } from '@maplibre/maplibre-react-native';

// OpenStreetMap vector tiles from OpenFreeMap: free, no key, OpenMapTiles
// schema. OSM knows Taldykorgan far better than Google does (some twenty
// thousand buildings carry a house number), so the map shows what drivers
// and riders actually look for: street names in Russian and house numbers.
//
type MapPalette = Record<
  | 'ground' | 'residential' | 'park' | 'water' | 'building' | 'buildingOutline'
  | 'roadMinor' | 'roadMinorCasing' | 'roadMajor' | 'roadMajorCasing' | 'roadHighway' | 'rail'
  | 'labelRoad' | 'labelHouse' | 'labelPoi' | 'labelPlace' | 'halo',
  string
>;

const darkPalette: MapPalette = {
  ground: '#24292D',
  residential: '#282D31',
  park: '#293934',
  water: '#243A46',
  building: '#30363A',
  buildingOutline: '#3A4045',
  roadMinor: '#40474C',
  roadMinorCasing: '#2E3337',
  roadMajor: '#53595E',
  roadMajorCasing: '#343A3E',
  roadHighway: '#696F78',
  rail: '#4B505B',
  labelRoad: '#D4D7DE',
  labelHouse: '#EDEEF1',
  labelPoi: '#AEB4C0',
  labelPlace: '#F4F4F5',
  halo: '#1E2025',
};

const lightPalette: MapPalette = {
  ground: '#DFE3E6',
  residential: '#E3E6E9',
  park: '#C1D7C2',
  water: '#B0CEDD',
  building: '#CFD4D8',
  buildingOutline: '#C7CBD3',
  roadMinor: '#FFFFFF',
  roadMinorCasing: '#D0D4DB',
  roadMajor: '#FFFFFF',
  roadMajorCasing: '#C8CED4',
  roadHighway: '#FCFCFD',
  rail: '#B5BAC3',
  labelRoad: '#3A3D45',
  labelHouse: '#24292D',
  labelPoi: '#5A5E68',
  labelPlace: '#16171B',
  halo: '#FFFFFF',
};

// The vector tiles carry the Russian name when OSM has one; most streets here
// are tagged in Russian already, and the plain name is the next best thing.
const nameRu = ['coalesce', ['get', 'name:ru'], ['get', 'name']] as unknown as string;

const minorRoads = ['minor', 'service', 'track'];
const majorRoads = ['primary', 'secondary', 'tertiary', 'trunk'];

/** The map in the app's current theme. */
export function mapStyleFor(scheme: 'light' | 'dark'): StyleSpecification {
  const palette = scheme === 'light' ? lightPalette : darkPalette;
  return {
  version: 8,
  name: 'Zhetysu Go',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    osm: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      attribution: '© OpenStreetMap',
    },
  },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': palette.ground } },
    {
      id: 'residential',
      type: 'fill',
      source: 'osm',
      'source-layer': 'landuse',
      filter: ['in', ['get', 'class'], ['literal', ['residential', 'suburb', 'neighbourhood']]],
      paint: { 'fill-color': palette.residential },
    },
    {
      id: 'park',
      type: 'fill',
      source: 'osm',
      'source-layer': 'park',
      paint: { 'fill-color': palette.park },
    },
    {
      id: 'greenery',
      type: 'fill',
      source: 'osm',
      'source-layer': 'landcover',
      filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood', 'farmland']]],
      paint: { 'fill-color': palette.park, 'fill-opacity': 0.6 },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'osm',
      'source-layer': 'water',
      paint: { 'fill-color': palette.water },
    },
    {
      id: 'waterway',
      type: 'line',
      source: 'osm',
      'source-layer': 'waterway',
      paint: { 'line-color': palette.water, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 18, 4] },
    },
    {
      id: 'building',
      type: 'fill',
      source: 'osm',
      'source-layer': 'building',
      minzoom: 14,
      paint: {
        'fill-color': palette.building,
        'fill-outline-color': palette.buildingOutline,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 16, 1],
      },
    },
    {
      id: 'road-minor-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', minorRoads]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': palette.roadMinorCasing,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 13, 1.5, 18, 16],
      },
    },
    {
      id: 'road-major-casing',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', [...majorRoads, 'motorway']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': palette.roadMajorCasing,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 2, 18, 26],
      },
    },
    {
      id: 'road-path',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      minzoom: 15,
      filter: ['==', ['get', 'class'], 'path'],
      paint: { 'line-color': palette.roadMinor, 'line-width': 1, 'line-dasharray': [2, 2] },
    },
    {
      id: 'road-minor',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', minorRoads]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': palette.roadMinor,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 13, 0.8, 18, 12],
      },
    },
    {
      id: 'road-major',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', majorRoads]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': palette.roadMajor,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 1, 18, 20],
      },
    },
    {
      id: 'road-highway',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'motorway'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': palette.roadHighway,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 8, 1, 18, 22],
      },
    },
    {
      id: 'rail',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'rail'],
      paint: { 'line-color': palette.rail, 'line-width': 1.5, 'line-dasharray': [3, 3] },
    },
    {
      id: 'house-number',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'housenumber',
      minzoom: 15.5,
      layout: {
        'text-field': ['get', 'housenumber'],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 15.5, 10, 17, 12, 19, 15],
        'text-padding': 2,
      },
      paint: {
        'text-color': palette.labelHouse,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'road-name',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'transportation_name',
      minzoom: 13,
      layout: {
        'symbol-placement': 'line',
        'text-field': nameRu,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 18, 15],
        'text-max-angle': 30,
        'symbol-spacing': 300,
      },
      paint: {
        'text-color': palette.labelRoad,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.6,
      },
    },
    {
      id: 'poi-name',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'poi',
      minzoom: 15,
      filter: ['has', 'name'],
      layout: {
        'text-field': nameRu,
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-max-width': 8,
        'text-padding': 4,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: {
        'text-color': palette.labelPoi,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.2,
      },
    },
    {
      id: 'place-name',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb', 'neighbourhood']]],
      layout: {
        'text-field': nameRu,
        'text-font': ['Noto Sans Bold'],
        'text-size': [
          'match',
          ['get', 'class'],
          ['city', 'town'],
          16,
          13,
        ],
      },
      paint: {
        'text-color': palette.labelPlace,
        'text-halo-color': palette.halo,
        'text-halo-width': 1.6,
      },
    },
  ],
};
}
