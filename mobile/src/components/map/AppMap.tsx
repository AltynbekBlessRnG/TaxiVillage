import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  NativeUserLocation,
  type CameraRef,
  type LngLatBounds,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { colors, currentScheme, themed } from '../../theme/colors';
import { mapStyleFor } from './mapStyle';

/** The same region shape the screens used with react-native-maps. */
export interface Region {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

export interface Coordinate {
  latitude: number;
  longitude: number;
}

export interface AppMapRef {
  animateToRegion(region: Region, duration?: number): void;
}

type Props = {
  initialRegion: Region;
  style?: StyleProp<ViewStyle>;
  showsUserLocation?: boolean;
  onRegionChangeComplete?: (region: Region) => void;
  /** Called when the person starts dragging the map. */
  onPanDrag?: () => void;
  /**
   * When this route changes, the camera frames it inside the part of the map
   * the panels leave visible.
   */
  fitCoordinates?: Coordinate[];
  /** Identify a moving route by trip and stage, so GPS fixes preserve manual zoom. */
  fitId?: string;
  fitPadding?: { top: number; right: number; bottom: number; left: number };
  /** False for small preview maps that only show where something is. */
  interactive?: boolean;
  children?: React.ReactNode;
};

function regionBounds(region: Region): LngLatBounds {
  const halfLat = Math.max(region.latitudeDelta, 0.0005) / 2;
  const halfLng = Math.max(region.longitudeDelta, 0.0005) / 2;
  return [
    region.longitude - halfLng,
    region.latitude - halfLat,
    region.longitude + halfLng,
    region.latitude + halfLat,
  ];
}

export const AppMap = forwardRef<AppMapRef, Props>(function AppMap(
  {
    initialRegion,
    style,
    showsUserLocation,
    onRegionChangeComplete,
    onPanDrag,
    fitCoordinates,
    fitId,
    fitPadding,
    interactive = true,
    children,
  },
  ref,
) {
  const cameraRef = useRef<CameraRef>(null);
  // Built once per mount; a theme switch remounts the screens.
  const mapStyle = useMemo(() => mapStyleFor(currentScheme()), []);
  // Like react-native-maps, the initial region applies once, on mount; the
  // screens recompute it on every render and later moves go through the ref.
  const initialBounds = useRef(regionBounds(initialRegion)).current;

  // Keyed on the ends and length, so a route re-sent with the same points
  // does not yank the camera back while the person is looking around.
  const fitKey =
    fitCoordinates && fitCoordinates.length >= 2
      ? [
          fitPadding?.top,
          fitPadding?.right,
          fitPadding?.bottom,
          fitPadding?.left,
          fitId ?? [
            fitCoordinates.length,
            fitCoordinates[0].latitude,
            fitCoordinates[0].longitude,
            fitCoordinates[fitCoordinates.length - 1].latitude,
            fitCoordinates[fitCoordinates.length - 1].longitude,
          ].join(','),
        ].join('|')
      : null;
  // Camera moves sent before the style has loaded are dropped natively.
  const [mapReady, setMapReady] = useState(false);
  const fitRef = useRef({ fitCoordinates, fitPadding });
  fitRef.current = { fitCoordinates, fitPadding };
  useEffect(() => {
    const points = fitRef.current.fitCoordinates;
    if (!fitKey || !points || !mapReady) {
      return;
    }
    const lats = points.map((point) => point.latitude);
    const lngs = points.map((point) => point.longitude);
    cameraRef.current?.fitBounds(
      [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      { padding: fitRef.current.fitPadding, duration: 400, easing: 'ease' },
    );
  }, [fitKey, mapReady]);

  useImperativeHandle(
    ref,
    () => ({
      animateToRegion(region, duration = 300) {
        cameraRef.current?.fitBounds(regionBounds(region), { duration, easing: 'ease' });
      },
    }),
    [],
  );

  return (
    <Map
      style={style ?? StyleSheet.absoluteFillObject}
      mapStyle={mapStyle}
      // The sheets cover the bottom of the screen; the OSM credit sits up top
      // where nothing hides it, as the licence asks.
      attribution
      attributionPosition={{ top: 8, right: 8 }}
      logo={false}
      compass={false}
      touchPitch={false}
      touchRotate={interactive}
      dragPan={interactive}
      touchZoom={interactive}
      doubleTapZoom={interactive}
      doubleTapHoldZoom={interactive}
      onDidFinishLoadingMap={() => setMapReady(true)}
      onRegionWillChange={(event) => {
        if (event.nativeEvent.userInteraction) {
          onPanDrag?.();
        }
      }}
      onRegionDidChange={(event) => {
        if (!onRegionChangeComplete) {
          return;
        }
        const view: ViewStateChangeEvent = event.nativeEvent;
        const [west, south, east, north] = view.bounds;
        onRegionChangeComplete({
          latitude: view.center[1],
          longitude: view.center[0],
          latitudeDelta: Math.abs(north - south),
          longitudeDelta: Math.abs(east - west),
        });
      }}
    >
      <Camera ref={cameraRef} initialViewState={{ bounds: initialBounds }} maxZoom={19} />
      {showsUserLocation ? <NativeUserLocation /> : null}
      {children}
    </Map>
  );
});

type PinProps = {
  coordinate: Coordinate;
  color: string;
  /** Pickup is a dot, the destination a square - the same marks as the address card. */
  shape?: 'circle' | 'square';
  size?: number;
};

export const MapPin: React.FC<PinProps> = ({ coordinate, color, shape = 'circle', size = 18 }) => (
  <Marker lngLat={[coordinate.longitude, coordinate.latitude]} anchor="center">
    <View
      style={[
        styles.pin,
        {
          width: size,
          height: size,
          borderRadius: shape === 'circle' ? size / 2 : 4,
          backgroundColor: color,
        },
      ]}
    />
  </Marker>
);

type ViewMarkerProps = {
  coordinate: Coordinate;
  children: React.ReactElement;
};

/** Any React view pinned to a point, centred on it (cars, the search radar). */
export const MapViewMarker: React.FC<ViewMarkerProps> = ({ coordinate, children }) => (
  <Marker lngLat={[coordinate.longitude, coordinate.latitude]} anchor="center">
    {children}
  </Marker>
);

type RouteProps = {
  id: string;
  coordinates: Coordinate[];
  color: string;
  width?: number;
};

/**
 * The route as a line with a dark outline, so it stays crisp over both the
 * light roads it follows and the darker blocks between them.
 */
export const MapRoute: React.FC<RouteProps> = ({ id, coordinates, color, width = 5 }) => {
  const data = useMemo<GeoJSON.Feature<GeoJSON.LineString>>(
    () => ({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: coordinates.map((point) => [point.longitude, point.latitude]),
      },
    }),
    [coordinates],
  );

  if (coordinates.length < 2) {
    return null;
  }

  return (
    <GeoJSONSource id={`${id}-source`} data={data}>
      <Layer
        id={`${id}-casing`}
        type="line"
        layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        paint={{
          // A dark edge on the dark map, a white one on the light map.
          'line-color': currentScheme() === 'light' ? colors.white : colors.shadow,
          'line-opacity': currentScheme() === 'light' ? 0.95 : 0.55,
          'line-width': width + 4,
        }}
      />
      <Layer
        id={`${id}-line`}
        type="line"
        layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        paint={{ 'line-color': color, 'line-width': width }}
      />
    </GeoJSONSource>
  );
};

const styles = themed(() => StyleSheet.create({
  pin: {
    borderWidth: 3,
    borderColor: colors.surface,
    shadowColor: colors.shadow,
    shadowOpacity: 0.4,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 4,
  },
}));
