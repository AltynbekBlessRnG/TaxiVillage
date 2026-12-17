import 'dotenv/config';

export default {
  "expo": {
    "name": "Zhetysu Go",
    "slug": "taxivillage",
    "version": "1.1.0",
    "icon": "./assets/icon.png",
    "orientation": "portrait",
    "userInterfaceStyle": "automatic",
    "backgroundColor": "#09090B",
    "androidStatusBar": {
      "barStyle": "light-content",
      "translucent": true
    },
    "androidNavigationBar": {
      "barStyle": "light-content"
    },
    "scheme": "zhetysu",
    "extra": {
      "googleMapsApiKey": process.env.GOOGLE_MAPS_API_KEY,
      "eas": {
  "projectId": "e0a60c8b-e165-49d7-9b26-4c97c40f3644"
}
    },
    "ios": {
      "bundleIdentifier": "com.zhetysu.go",
      "config": {
        "usesNonExemptEncryption": false
      },
      "infoPlist": {
        "NSLocationWhenInUseUsageDescription": "Zhetysu Go использует геопозицию, чтобы показать вас на карте, подставить адрес подачи и доставки и найти ближайших водителей.",
        "NSLocationAlwaysAndWhenInUseUsageDescription": "Когда вы на смене как водитель или курьер, Zhetysu Go использует геопозицию, чтобы присылать заказы рядом и показывать клиенту, где вы едете, — в том числе когда приложение свёрнуто.",
        "NSLocationAlwaysUsageDescription": "Когда вы на смене как водитель или курьер, Zhetysu Go использует геопозицию, чтобы присылать заказы рядом и показывать клиенту, где вы едете, — в том числе когда приложение свёрнуто.",
        "NSPhotoLibraryUsageDescription": "Zhetysu Go открывает галерею, чтобы вы выбрали фото профиля или снимок документа водителя."
      },
      "privacyManifests": {
        "NSPrivacyTracking": false,
        "NSPrivacyTrackingDomains": [],
        "NSPrivacyAccessedAPITypes": [
          {
            "NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategoryUserDefaults",
            "NSPrivacyAccessedAPITypeReasons": ["CA92.1"]
          }
        ]
      }
    },
    "android": {
      "package": "com.zhetysu.go",
      // Без adaptiveIcon Android 8+ не собирает иконку и показывает стандартную
      // зелёную. Логотип в foreground уже уменьшен в безопасную зону 66%,
      // иначе маска срезает верх и низ метки.
      "adaptiveIcon": {
        "foregroundImage": "./assets/adaptive-icon.png",
        "backgroundColor": "#0B0F15"
      },
      "softwareKeyboardLayoutMode": "resize",
      "permissions": [
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_LOCATION",
        "android.permission.INTERNET",
        "android.permission.VIBRATE"
      ],
      // expo-audio's own manifest asks for the microphone; the app only plays
      // the new-order chime and never records.
      "blockedPermissions": [
        "android.permission.RECORD_AUDIO"
      ],
      "usesCleartextTraffic": false
    },
    "plugins": [
      // SDK 58 asks for these two to be listed explicitly.
      "expo-asset",
      "expo-status-bar",
      // The map is MapLibre over OpenStreetMap tiles; no Google SDK and no
      // map key in the app any more.
      "@maplibre/maplibre-react-native",
      [
        // Playback only (the new-order chime): no recording, no background
        // audio service. The purpose string exists because App Store
        // processing flags any binary that links recording APIs without one.
        "expo-audio",
        {
          "microphonePermission": "Zhetysu Go не использует микрофон — только проигрывает звук нового заказа.",
          "recordAudioAndroid": false,
          "enableBackgroundPlayback": false
        }
      ],
      [
        // The logo art sits on a #0B1016 square, so the splash uses that
        // colour too - on the app's #09090B the square would show as a box.
        "expo-splash-screen",
        {
          "image": "./assets/adaptive-icon.png",
          "imageWidth": 220,
          "resizeMode": "contain",
          "backgroundColor": "#0B1016"
        }
      ],
      [
        "expo-location",
        {
          "locationAlwaysAndWhenInUsePermission": "Разрешите Zhetysu Go доступ к геопозиции, пока вы на смене как водитель или курьер, — в том числе когда приложение свёрнуто.",
          "locationAlwaysPermission": "Разрешите Zhetysu Go доступ к геопозиции, пока вы на смене как водитель или курьер, — в том числе когда приложение свёрнуто.",
          "locationWhenInUsePermission": "Разрешите Zhetysu Go доступ к геопозиции, чтобы показать карту и подставить адрес подачи или доставки.",
          "isIosBackgroundLocationEnabled": true,
          "isAndroidBackgroundLocationEnabled": false
        }
      ],
      [
        "expo-image-picker",
        {
          "photosPermission": "Zhetysu Go открывает галерею, чтобы вы выбрали фото профиля или снимок документа водителя.",
          "cameraPermission": "Zhetysu Go включает камеру, чтобы вы сняли фото профиля или документ водителя.",
          "microphonePermission": false
        }
      ],
      "expo-font",
      "expo-notifications"
    ]
  }
};
