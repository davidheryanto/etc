# Client config to stop using all identities loaded by agent
# https://serverfault.com/a/515214/530228
#
# IdentitiesOnly yes prevent this error: Too many authentication failures
# when SSH server rejects login from incorrect private keys loaded
#
# Edit this file: ~/.ssh/config


Host *
    IdentitiesOnly yes

Host github.com
    User git
    IdentityFile ~/.ssh/private_key_for_github

Host 1.2.3.4
    Port 1111
    User username
    IdentityFile ~/.ssh/private_key_onetwothreefour

# Run command on remote server immediately
# For command that requires tty like htop use -t to force tty allocation
# https://explainshell.com/explain?cmd=ssh%20-t
ssh -t user@host htop

# Prefer post-quantum key exchange on macOS
# Checked 2026-12 on macOS 27.2.1, OpenSSH_10.5p1. Still needed only while
# this prints the P-256 line: grep -i kex /etc/ssh/crypto/apple.conf
# Apple's /etc/ssh/crypto.conf (symlink to /etc/ssh/crypto/apple.conf) has
# "KexAlgorithms ^ecdh-sha2-nistp256", which puts P-256 ahead of the
# post-quantum hybrid ML-KEM. Override it per user (no sudo, survives macOS
# updates) by making this the FIRST line of ~/.ssh/config:
KexAlgorithms ^mlkem768x25519-sha256,sntrup761x25519-sha512

# Check: the first lists mlkem768x25519-sha256 first, the second shows it negotiated
ssh -G host | grep -i kexalgorithms
ssh -v user@host exit 2>&1 | grep "kex: algorithm"
