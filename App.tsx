
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality, LiveSession } from '@google/genai';
import { ConnectionStatus, TranscriptMessage } from './types';
import { createBlob, decode, decodeAudioData } from './utils/audio';
import { StatusIndicator } from './components/StatusIndicator';
import { ConversationView } from './components/ConversationView';

const MIC_SAMPLE_RATE = 16000;
const GEMINI_SAMPLE_RATE = 24000;

// Icon components defined outside to prevent re-creation on render
const MicIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
  </svg>
);

const StopIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 10h6v4H9z" />
  </svg>
);

export default function App() {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(ConnectionStatus.IDLE);
  const [transcripts, setTranscripts] = useState<TranscriptMessage[]>([]);

  const sessionRef = useRef<LiveSession | null>(null);
  const audioResourcesRef = useRef<{
    stream: MediaStream;
    inputAudioContext: AudioContext;
    outputAudioContext: AudioContext;
    processor: ScriptProcessorNode;
  } | null>(null);

  const cleanupAudio = useCallback(() => {
    if (audioResourcesRef.current) {
      audioResourcesRef.current.stream.getTracks().forEach(track => track.stop());
      audioResourcesRef.current.processor.disconnect();
      audioResourcesRef.current.inputAudioContext.close().catch(console.error);
      audioResourcesRef.current.outputAudioContext.close().catch(console.error);
      audioResourcesRef.current = null;
    }
  }, []);

  const stopConversation = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.close();
      setConnectionStatus(ConnectionStatus.CLOSED);
      cleanupAudio();
      sessionRef.current = null;
    }
  }, [cleanupAudio]);

  const handleStartConversation = useCallback(async () => {
    setTranscripts([]);
    setConnectionStatus(ConnectionStatus.CONNECTING);

    if (!process.env.API_KEY) {
      alert("API_KEY environment variable not set.");
      setConnectionStatus(ConnectionStatus.ERROR);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const inputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: MIC_SAMPLE_RATE });
      const outputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: GEMINI_SAMPLE_RATE });
      const outputSources = new Set<AudioBufferSourceNode>();
      let nextStartTime = 0;

      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            setConnectionStatus(ConnectionStatus.CONNECTED);
            const source = inputAudioContext.createMediaStreamSource(stream);
            const processor = inputAudioContext.createScriptProcessor(4096, 1, 1);
            
            processor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              const pcmBlob = createBlob(inputData);
              sessionPromise.then(session => session.sendRealtimeInput({ media: pcmBlob })).catch(console.error);
            };

            source.connect(processor);
            processor.connect(inputAudioContext.destination);

            audioResourcesRef.current = { stream, inputAudioContext, outputAudioContext, processor };
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.serverContent?.inputTranscription) {
              const { text } = message.serverContent.inputTranscription;
              setTranscripts(prev => {
                const last = prev[prev.length - 1];
                if (last?.speaker === 'user' && !last.isFinal) {
                  const updatedLast = { ...last, text: last.text + text };
                  return [...prev.slice(0, -1), updatedLast];
                }
                return [...prev, { speaker: 'user', text, isFinal: false }];
              });
            } else if (message.serverContent?.outputTranscription) {
              const { text } = message.serverContent.outputTranscription;
              setTranscripts(prev => {
                const last = prev[prev.length - 1];
                if (last?.speaker === 'model' && !last.isFinal) {
                  const updatedLast = { ...last, text: last.text + text };
                  return [...prev.slice(0, -1), updatedLast];
                }
                return [...prev, { speaker: 'model', text, isFinal: false }];
              });
            } else if (message.serverContent?.turnComplete) {
              setTranscripts(prev => prev.map(msg => msg.isFinal ? msg : { ...msg, isFinal: true }));
            }

            const audioData = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (audioData) {
              nextStartTime = Math.max(nextStartTime, outputAudioContext.currentTime);
              const audioBuffer = await decodeAudioData(decode(audioData), outputAudioContext, GEMINI_SAMPLE_RATE, 1);
              const source = outputAudioContext.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(outputAudioContext.destination);
              source.addEventListener('ended', () => outputSources.delete(source));
              source.start(nextStartTime);
              nextStartTime += audioBuffer.duration;
              outputSources.add(source);
            }

            if(message.serverContent?.interrupted){
              outputSources.forEach(s => s.stop());
              outputSources.clear();
              nextStartTime = 0;
            }
          },
          onclose: () => {
            stopConversation();
          },
          onerror: (e) => {
            console.error('Session error:', e);
            setConnectionStatus(ConnectionStatus.ERROR);
            stopConversation();
          },
        },
      });

      sessionRef.current = await sessionPromise;
    } catch (error) {
      console.error('Failed to start conversation:', error);
      setConnectionStatus(ConnectionStatus.ERROR);
      alert('Could not start microphone. Please grant permission and try again.');
    }
  }, [stopConversation]);

  useEffect(() => {
    return () => {
      if (sessionRef.current) {
        stopConversation();
      }
    };
  }, [stopConversation]);
  
  const isConversing = connectionStatus === ConnectionStatus.CONNECTED || connectionStatus === ConnectionStatus.CONNECTING;

  return (
    <div className="bg-gray-900 text-white min-h-screen flex flex-col items-center justify-center font-sans p-4">
      <div className="w-full max-w-2xl h-[90vh] flex flex-col items-center space-y-4">
        <h1 className="text-3xl font-bold text-center">Gemini Live Conversation</h1>
        <p className="text-gray-400 text-center px-4">
          Tap the button and start talking to have a real-time conversation with Gemini.
        </p>
        <div className="w-full flex items-center justify-center p-2 rounded-lg bg-gray-800">
          <StatusIndicator status={connectionStatus} />
        </div>
        
        <ConversationView messages={transcripts} />

        <div className="pt-4">
            <button
              onClick={isConversing ? stopConversation : handleStartConversation}
              disabled={connectionStatus === ConnectionStatus.CONNECTING}
              className={`
                flex items-center justify-center space-x-3 w-48 h-16 rounded-full text-lg font-semibold transition-all duration-300
                focus:outline-none focus:ring-4 focus:ring-offset-2 focus:ring-offset-gray-900 shadow-lg
                ${connectionStatus === ConnectionStatus.CONNECTING ? 'bg-yellow-600 cursor-not-allowed' : ''}
                ${connectionStatus === ConnectionStatus.CONNECTED ? 'bg-red-600 hover:bg-red-700 focus:ring-red-500' : ''}
                ${!isConversing ? 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500' : ''}
              `}
            >
              {isConversing ? <StopIcon /> : <MicIcon />}
              <span>
                {connectionStatus === ConnectionStatus.CONNECTING && 'Connecting...'}
                {connectionStatus === ConnectionStatus.CONNECTED && 'Stop'}
                {(connectionStatus === ConnectionStatus.IDLE || connectionStatus === ConnectionStatus.CLOSED || connectionStatus === ConnectionStatus.ERROR) && 'Start'}
              </span>
            </button>
        </div>
      </div>
    </div>
  );
}
