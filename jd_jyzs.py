# -*- coding: utf-8 -*-
'''
new Env('交易指数');
56 10 * * * jd_jyzs.py
版本：20261230
'''
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) or '.')
from _boot import run
run(__file__)
