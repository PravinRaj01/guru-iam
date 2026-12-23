import { useState, useRef, useCallback } from 'react';
import { transcribeAudio } from '@guru/shared/api/aiService';
import { ApiError } from '@/services/apiClient';
import { useToast } from '@/hooks/use-toast';

export const useVoiceRecording = (onTranscription: (text: string) => void) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const { toast } = useToast();

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        } 
      });
      
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: 'audio/webm;codecs=opus'
      });
      
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];
      
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };
      
      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(chunksRef.current, { type: 'audio/webm' });
        stream.getTracks().forEach(track => track.stop());
        
        // Process the audio
        await processAudio(audioBlob);
      };
      
      mediaRecorder.start();
      setIsRecording(true);
    } catch (error) {
      console.error('Error starting recording:', error);
      toast({
        title: "Microphone Access Required",
        description: "Please enable microphone access to use voice recording.",
        variant: "destructive",
      });
    }
  }, [toast]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }, [isRecording]);

  const processAudio = async (audioBlob: Blob) => {
    setIsProcessing(true);
    try {
      // Sent as the recorded file (multipart), not base64: smaller, and within
      // the API's 4 MB limit for about 4 minutes of speech.
      const data = await transcribeAudio(audioBlob);
      if (data.text) {
        onTranscription(data.text);
      } else {
        toast({
          title: "No speech detected",
          description: "Please try speaking more clearly.",
          variant: "default",
        });
      }
    } catch (error: unknown) {
      console.error('Error processing audio:', error);
      toast({
        title: "Transcription Error",
        // The server says why, e.g. that the user's own model didn't answer.
        description:
          error instanceof ApiError && error.message
            ? error.message
            : "Failed to process voice recording. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return {
    isRecording,
    isProcessing,
    startRecording,
    stopRecording,
  };
};
