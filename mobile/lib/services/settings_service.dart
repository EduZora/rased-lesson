import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/app_settings.dart';
import '../models/enums.dart';

/// Manages persistent app preferences and secure storage for the Gemini API key.
///
/// The API key is stored in [FlutterSecureStorage] with a safe fallback to
/// [SharedPreferences] if the platform keystore is unavailable (for example in
/// emulators or headless test environments).
class SettingsService {
  SettingsService({
    FlutterSecureStorage? secureStorage,
    this._preferences,
  }) : _secureStorage =
           secureStorage ??
           const FlutterSecureStorage(
             aOptions: AndroidOptions(resetOnError: true),
             iOptions: IOSOptions(
               accessibility: KeychainAccessibility.first_unlock,
             ),
           );

  static const String _apiKeySecureKey = 'rased_gemini_api_key';
  static const String _apiKeyFallbackKey = 'rased_gemini_api_key_fallback';
  static const String _transcriptionModeKey = 'rased_transcription_mode';
  static const String _showOriginalKey = 'rased_show_original_by_default';
  static const String _darkModeKey = 'rased_dark_mode';
  static const String _translateToArabicKey = 'rased_translate_to_arabic';
  static const String _customVocabularyKey = 'rased_custom_vocabulary';

  final FlutterSecureStorage _secureStorage;
  SharedPreferences? _preferences;

  Future<SharedPreferences> _getPrefs() async {
    return _preferences ??= await SharedPreferences.getInstance();
  }

  /// Loads all saved [AppSettings] from local storage.
  Future<AppSettings> loadSettings() async {
    final prefs = await _getPrefs();
    final apiKey = await _readApiKey(prefs);

    return AppSettings(
      apiKey: apiKey,
      transcriptionMode: TranscriptionMode.fromValue(
        prefs.getString(_transcriptionModeKey),
      ),
      showOriginalByDefault: prefs.getBool(_showOriginalKey) ?? true,
      darkMode: prefs.getBool(_darkModeKey) ?? false,
      translateToArabic: prefs.getBool(_translateToArabicKey) ?? true,
      customVocabulary: prefs.getStringList(_customVocabularyKey) ?? const [],
    );
  }

  /// Saves all [AppSettings], keeping the API key in secure storage.
  Future<void> saveSettings(AppSettings settings) async {
    final prefs = await _getPrefs();
    await prefs.setString(
      _transcriptionModeKey,
      settings.transcriptionMode.apiValue,
    );
    await prefs.setBool(_showOriginalKey, settings.showOriginalByDefault);
    await prefs.setBool(_darkModeKey, settings.darkMode);
    await prefs.setBool(_translateToArabicKey, settings.translateToArabic);
    await prefs.setStringList(
      _customVocabularyKey,
      settings.customVocabulary
          .map((item) => item.trim())
          .where((item) => item.isNotEmpty)
          .toList(),
    );

    if (settings.apiKey.trim().isEmpty) {
      await clearApiKey();
    } else {
      await saveApiKey(settings.apiKey);
    }
  }

  /// Saves the Gemini API key securely, falling back to [SharedPreferences]
  /// if secure storage throws on the current device.
  Future<void> saveApiKey(String apiKey) async {
    final trimmed = apiKey.trim();
    final prefs = await _getPrefs();

    if (trimmed.isEmpty) {
      await clearApiKey();
      return;
    }

    try {
      await _secureStorage.write(key: _apiKeySecureKey, value: trimmed);
      await prefs.remove(_apiKeyFallbackKey);
    } catch (_) {
      await prefs.setString(_apiKeyFallbackKey, trimmed);
    }
  }

  /// Deletes the saved Gemini API key from both secure and fallback storage.
  Future<void> clearApiKey() async {
    final prefs = await _getPrefs();
    try {
      await _secureStorage.delete(key: _apiKeySecureKey);
    } catch (_) {
      // Ignore secure storage failures when clearing.
    }
    await prefs.remove(_apiKeyFallbackKey);
  }

  Future<String> _readApiKey(SharedPreferences prefs) async {
    try {
      final secureValue = await _secureStorage.read(key: _apiKeySecureKey);
      if (secureValue != null && secureValue.trim().isNotEmpty) {
        return secureValue.trim();
      }
    } catch (_) {
      // Fall back to SharedPreferences below.
    }
    return (prefs.getString(_apiKeyFallbackKey) ?? '').trim();
  }
}
