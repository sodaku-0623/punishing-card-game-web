'use client';

import React from 'react';
import { GuideBook } from '@/components/guide/GuideBook';

interface RuleGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function RuleGuideModal({ isOpen, onClose }: RuleGuideModalProps) {
  return isOpen ? <GuideBook onClose={onClose} /> : null;
}
