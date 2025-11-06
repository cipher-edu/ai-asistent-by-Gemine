
import React, { useEffect, useRef } from 'react';
import { TranscriptMessage } from '../types';

interface ConversationViewProps {
  messages: TranscriptMessage[];
}

const ChatBubble: React.FC<{ message: TranscriptMessage }> = ({ message }) => {
  const isUser = message.speaker === 'user';
  const bubbleClasses = isUser
    ? 'bg-blue-600 self-end'
    : 'bg-gray-700 self-start';
  const textClasses = message.isFinal ? 'text-white' : 'text-gray-400 italic';

  return (
    <div
      className={`max-w-xs md:max-w-md lg:max-w-2xl rounded-xl px-4 py-2 my-1 transition-colors duration-300 ${bubbleClasses}`}
    >
      <p className={`text-base ${textClasses}`}>{message.text}</p>
    </div>
  );
};

export const ConversationView: React.FC<ConversationViewProps> = ({ messages }) => {
  const endOfMessagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  return (
    <div className="flex-1 w-full p-4 overflow-y-auto bg-gray-800/50 rounded-lg border border-gray-700">
      <div className="flex flex-col space-y-2">
        {messages.length === 0 ? (
          <div className="flex items-center justify-center h-full text-gray-400">
            <p>Start the conversation to see the transcript here.</p>
          </div>
        ) : (
          messages.map((msg, index) => (
            <ChatBubble key={index} message={msg} />
          ))
        )}
        <div ref={endOfMessagesRef} />
      </div>
    </div>
  );
};
