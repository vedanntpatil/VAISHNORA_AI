import React, { useState, useEffect, useRef } from 'react';
import Header from './components/Header';
import AtmosphericCanvas from './components/AtmosphericCanvas';
import WeatherDashboard from './components/WeatherDashboard';
import AudioVisualizer from './components/AudioVisualizer';
import VoiceControlFAB from './components/VoiceControlFAB';
import AudioControls from './components/AudioControls';
import ChatTranscript from './components/ChatTranscript';
import SettingsModal from './components/SettingsModal';

import { fetchLiveWeather, getUserLocation } from './services/weatherService';
import { VaishnoraAudioEngine } from './services/audioEngine';
import { queryVaishnoraAgent } from './services/aiAgent';

export default function App() {
  // Weather & Geospatial State
  const [weatherData, setWeatherData] = useState(null);
  const [locationName, setLocationName] = useState('Detecting Location...');
  const [isGeoLoading, setIsGeoLoading] = useState(false);

  // Audio Engine State
  const audioEngineRef = useRef(null);
  const [appState, setAppState] = useState('idle'); // 'idle' | 'listening' | 'processing' | 'speaking'
  const [currentLang, setCurrentLang] = useState('en-US');
  const [playbackSpeed, setPlaybackSpeed] = useState('1.0');
  const [isMuted, setIsMuted] = useState(false);
  const [ttsEngine, setTtsEngine] = useState('native');

  // Keys
  const [elevenLabsKey, setElevenLabsKey] = useState(localStorage.getItem('vaishnora_el_key') || '');
  const [elevenLabsVoiceId, setElevenLabsVoiceId] = useState(localStorage.getItem('vaishnora_el_voice') || '21m00Tcm4TlvDq8ikWAM');
  const [geminiKey, setGeminiKey] = useState(localStorage.getItem('vaishnora_gem_key') || '');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Transcript History
  const [transcriptLogs, setTranscriptLogs] = useState([
    {
      sender: 'ai',
      text: 'Greetings! I am Vaishnora AI, your real-time micro-climate voice assistant. Tap the microphone and speak in your language!',
      lang: 'en-US',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);

  // Instantiate VaishnoraAudioEngine
  useEffect(() => {
    const engine = new VaishnoraAudioEngine(currentLang);
    audioEngineRef.current = engine;
    if (elevenLabsKey) engine.setElevenLabsConfig(elevenLabsKey, elevenLabsVoiceId);
  }, []);

  // Sync Audio Engine settings when changed
  useEffect(() => {
    if (audioEngineRef.current) {
      audioEngineRef.current.setLanguage(currentLang);
      audioEngineRef.current.setPlaybackRate(playbackSpeed);
      audioEngineRef.current.setMuted(isMuted);
      audioEngineRef.current.setElevenLabsConfig(ttsEngine === 'elevenlabs' ? elevenLabsKey : '', elevenLabsVoiceId);
    }
  }, [currentLang, playbackSpeed, isMuted, ttsEngine, elevenLabsKey, elevenLabsVoiceId]);

  // Initial Location & Weather Load
  useEffect(() => {
    loadDefaultLocationWeather();
  }, []);

  const loadDefaultLocationWeather = async () => {
    setIsGeoLoading(true);
    try {
      const loc = await getUserLocation();
      setLocationName(loc.name);
      const data = await fetchLiveWeather(loc.latitude, loc.longitude);
      setWeatherData({ ...data, locationName: loc.name });
    } catch (err) {
      console.error("Failed to load initial location weather:", err);
    } finally {
      setIsGeoLoading(false);
    }
  };

  const handleLocationChange = async (lat, lon, name) => {
    setLocationName(name);
    try {
      const data = await fetchLiveWeather(lat, lon);
      setWeatherData({ ...data, locationName: name });
    } catch (err) {
      console.error("Failed to fetch weather for search location:", err);
    }
  };

  // Process voice prompt -> AI Telemetry Agent -> Spoken Voice Audio
  const processVoiceInput = async (spokenText) => {
    if (!spokenText || spokenText.trim().length === 0) {
      setAppState('idle');
      return;
    }

    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // 1. Add User transcript
    setTranscriptLogs(prev => [
      ...prev,
      { sender: 'user', text: spokenText, lang: currentLang, timestamp: timeStr }
    ]);

    setAppState('processing');

    // 2. Query AI Telemetry Agent
    const aiResponseText = await queryVaishnoraAgent(spokenText, weatherData, currentLang, geminiKey);

    // 3. Add AI transcript
    setTranscriptLogs(prev => [
      ...prev,
      { sender: 'ai', text: aiResponseText, lang: currentLang, timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
    ]);

    // 4. Synthesize spoken voice audio response
    if (audioEngineRef.current) {
      setAppState('speaking');
      audioEngineRef.current.speak(
        aiResponseText,
        () => setAppState('speaking'),
        () => setAppState('idle'),
        (err) => {
          console.error("Speech playback error:", err);
          setAppState('idle');
        }
      );
    } else {
      setAppState('idle');
    }
  };

  // Toggle STT Voice Listening
  const handleMicClick = () => {
    if (appState === 'listening') {
      if (audioEngineRef.current) audioEngineRef.current.stopListening();
      setAppState('idle');
      return;
    }

    if (appState === 'speaking') {
      if (audioEngineRef.current) audioEngineRef.current.stopSpeaking();
    }

    setAppState('listening');

    if (audioEngineRef.current) {
      audioEngineRef.current.listen(
        (text, isFinal) => {
          if (isFinal) {
            processVoiceInput(text);
          }
        },
        (err) => {
          console.warn("STT Error:", err);
          setAppState('idle');
        },
        () => {
          // If ended without final, reset state if still in listening
          setAppState(prev => (prev === 'listening' ? 'idle' : prev));
        }
      );
    }
  };

  const handleStopClick = () => {
    if (audioEngineRef.current) {
      audioEngineRef.current.stopSpeaking();
      audioEngineRef.current.stopListening();
    }
    setAppState('idle');
  };

  const handleReplayAudio = (text, lang) => {
    if (audioEngineRef.current) {
      audioEngineRef.current.setLanguage(lang || currentLang);
      setAppState('speaking');
      audioEngineRef.current.speak(
        text,
        () => setAppState('speaking'),
        () => setAppState('idle'),
        () => setAppState('idle')
      );
    }
  };

  const handleSaveElevenLabsKey = (key) => {
    setElevenLabsKey(key);
    localStorage.setItem('vaishnora_el_key', key);
  };

  const handleSaveElevenLabsVoiceId = (voiceId) => {
    setElevenLabsVoiceId(voiceId);
    localStorage.setItem('vaishnora_el_voice', voiceId);
  };

  const handleSaveGeminiKey = (key) => {
    setGeminiKey(key);
    localStorage.setItem('vaishnora_gem_key', key);
  };

  return (
    <div className="relative min-h-screen bg-slate-950 text-slate-100 font-sans overflow-x-hidden pb-12">
      {/* Background Animated Weather Canvas */}
      <AtmosphericCanvas
        theme={weatherData?.theme || 'clear-day'}
        isDay={weatherData?.isDay ?? true}
      />

      {/* Main Container */}
      <div className="relative z-10 max-w-5xl mx-auto px-4 py-6 space-y-6">
        {/* Navbar */}
        <Header
          onOpenSettings={() => setIsSettingsOpen(true)}
          currentLang={currentLang}
        />

        {/* Live Weather & Geospatial Dashboard */}
        <WeatherDashboard
          weatherData={weatherData}
          locationName={locationName}
          onLocationChange={handleLocationChange}
          onAutoDetectLocation={loadDefaultLocationWeather}
          isGeoLoading={isGeoLoading}
        />

        {/* Web Audio API AnalyserNode Frequency Visualizer Canvas */}
        <AudioVisualizer
          audioEngine={audioEngineRef.current}
          appState={appState}
        />

        {/* Central Pulsating Voice FAB */}
        <VoiceControlFAB
          appState={appState}
          onMicClick={handleMicClick}
          onStopClick={handleStopClick}
        />

        {/* Audio Toolbar Controls (10 Languages, Speed, Mute, Engine) */}
        <AudioControls
          currentLang={currentLang}
          onLanguageChange={setCurrentLang}
          playbackSpeed={playbackSpeed}
          onSpeedChange={setPlaybackSpeed}
          isMuted={isMuted}
          onMuteToggle={() => setIsMuted(!isMuted)}
          ttsEngine={ttsEngine}
          onEngineToggle={() => setTtsEngine(prev => prev === 'native' ? 'elevenlabs' : 'native')}
          hasElevenLabsKey={!!elevenLabsKey}
        />

        {/* Multilingual Voice Chat Transcript */}
        <ChatTranscript
          transcriptLogs={transcriptLogs}
          onReplayAudio={handleReplayAudio}
          onClearLogs={() => setTranscriptLogs([])}
        />
      </div>

      {/* API Key Configurations Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        elevenLabsKey={elevenLabsKey}
        onSaveElevenLabsKey={handleSaveElevenLabsKey}
        elevenLabsVoiceId={elevenLabsVoiceId}
        onSaveElevenLabsVoiceId={handleSaveElevenLabsVoiceId}
        geminiKey={geminiKey}
        onSaveGeminiKey={handleSaveGeminiKey}
      />
    </div>
  );
}
