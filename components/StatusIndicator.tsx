
import React from 'react';
import { ConnectionStatus } from '../types';

interface StatusIndicatorProps {
  status: ConnectionStatus;
}

const statusConfig = {
  [ConnectionStatus.IDLE]: { text: 'Idle', color: 'bg-gray-500' },
  [ConnectionStatus.CONNECTING]: { text: 'Connecting...', color: 'bg-yellow-500 animate-pulse' },
  [ConnectionStatus.CONNECTED]: { text: 'Connected', color: 'bg-green-500' },
  [ConnectionStatus.ERROR]: { text: 'Error', color: 'bg-red-500' },
  [ConnectionStatus.CLOSED]: { text: 'Disconnected', color: 'bg-gray-500' },
};

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({ status }) => {
  const { text, color } = statusConfig[status];

  return (
    <div className="flex items-center space-x-2">
      <div className={`w-3 h-3 rounded-full ${color}`}></div>
      <span className="text-sm text-gray-300 font-medium">{text}</span>
    </div>
  );
};
