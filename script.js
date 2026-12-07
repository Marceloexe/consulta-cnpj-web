document.addEventListener('DOMContentLoaded', () => {
    const cnpjInput = document.getElementById('cnpjInput');
    const searchBtn = document.getElementById('searchBtn');
    const errorMsg = document.getElementById('errorMsg');
    const loadingState = document.getElementById('loadingState');
    const resultsContainer = document.getElementById('resultsContainer');
    const historyContainer = document.getElementById('historyContainer');
    const historyList = document.getElementById('historyList');
    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toastMsg');
    const copyRawCnpjBtn = document.getElementById('copyRawCnpj');
    const themeToggleBtn = document.getElementById('themeToggleBtn');

    let currentRawCnpj = '';

    // Dark Mode Toggle & Initialization
    const savedTheme = localStorage.getItem('theme');
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

    if (savedTheme === 'dark' || (!savedTheme && systemPrefersDark)) {
        document.body.classList.add('dark-mode');
        updateThemeIcon(true);
    } else {
        updateThemeIcon(false);
    }

    if (themeToggleBtn) {
        themeToggleBtn.addEventListener('click', () => {
            const isDark = document.body.classList.toggle('dark-mode');
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
            updateThemeIcon(isDark);
        });
    }

    function updateThemeIcon(isDark) {
        if (!themeToggleBtn) return;
        const icon = themeToggleBtn.querySelector('i');
        if (icon) {
            icon.className = isDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
        }
        themeToggleBtn.title = isDark ? 'Alternar para modo claro' : 'Alternar para modo escuro';
    }

    // Load history on startup
    renderHistory();

    // CNPJ Input Mask
    cnpjInput.addEventListener('input', (e) => {
        const inputValue = typeof e.target.value === 'string' ? e.target.value : String(e.target.value || '');
        let value = inputValue.replace(/\D/g, '');
        if (value.length > 14) value = value.slice(0, 14);

        if (value.length > 12) {
            value = value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2}).*/, '$1.$2.$3/$4-$5');
        } else if (value.length > 8) {
            value = value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4}).*/, '$1.$2.$3/$4');
        } else if (value.length > 5) {
            value = value.replace(/^(\d{2})(\d{3})(\d{3}).*/, '$1.$2.$3');
        } else if (value.length > 2) {
            value = value.replace(/^(\d{2})(\d{3}).*/, '$1.$2');
        }
        e.target.value = value;
    });

    // Enter key support
    cnpjInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            handleSearch();
        }
    });

    searchBtn.addEventListener('click', () => {
        handleSearch();
    });

    // Copy raw CNPJ button handler
    if (copyRawCnpjBtn) {
        copyRawCnpjBtn.addEventListener('click', () => {
            if (currentRawCnpj) {
                copyToClipboard(currentRawCnpj, 'CNPJ limpo copiado!');
            }
        });
    }

    // General copy buttons handler (delegated)
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-copy');
        if (!btn) return;
        const targetId = btn.getAttribute('data-copy-target');
        if (targetId) {
            const el = document.getElementById(targetId);
            if (el) {
                copyToClipboard(el.textContent.trim(), 'Copiado para a área de transferência!');
            }
        }
    });

    function handleSearch(targetCnpj = null) {
        const inputVal = cnpjInput && typeof cnpjInput.value === 'string' ? cnpjInput.value : String(cnpjInput && cnpjInput.value ? cnpjInput.value : '');
        const rawCnpj = targetCnpj || inputVal.replace(/\D/g, '');
        
        hideError();

        if (rawCnpj.length !== 14) {
            showError('CNPJ inválido. O CNPJ deve conter exatamente 14 dígitos.');
            return;
        }

        if (targetCnpj) {
            cnpjInput.value = formatCnpj(targetCnpj);
        }

        executeCnpjQuery(rawCnpj);
    }

    async function executeCnpjQuery(rawCnpj) {
        showLoading(true);
        hideResults();

        try {
            let data = null;
            let success = false;

            // 1. Try BrasilAPI
            try {
                const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${rawCnpj}`);
                if (response.ok) {
                    data = await response.json();
                    success = true;
                } else {
                    if (response.status === 400) {
                        throw new Error('CNPJ inválido (400). Verifique os dígitos informados.');
                    }
                    if (response.status === 429) {
                        throw new Error('Muitas requisições. Aguarde um momento antes de tentar novamente.');
                    }
                    // For 404 or 5xx, try fallback
                    if (response.status === 404 || (response.status >= 500 && response.status < 600)) {
                        console.warn(`BrasilAPI error ${response.status}. Tentando fallback (Minha Receita)...`);
                        data = await fetchMinhaReceita(rawCnpj);
                        success = true;
                    } else {
                        throw new Error(`Erro na consulta (Código ${response.status}).`);
                    }
                }
            } catch (err) {
                if (err.message.includes('CNPJ inválido') || err.message.includes('Muitas requisições')) {
                    throw err;
                }
                // Network error or fallback needed
                console.warn('Falha na BrasilAPI, tentando fallback para Minha Receita...', err);
                data = await fetchMinhaReceita(rawCnpj);
                success = true;
            }

            if (success && data) {
                currentRawCnpj = rawCnpj;
                populateData(data);
                saveToHistory(rawCnpj, data.razao_social || data.nome_favorecido || 'Empresa');
                showResults(true);
            }
        } catch (error) {
            showError(error.message || 'Erro ao consultar o CNPJ. Verifique sua conexão ou tente novamente mais tarde.');
        } finally {
            showLoading(false);
        }
    }

    async function fetchMinhaReceita(rawCnpj) {
        const response = await fetch(`https://minhareceita.org/${rawCnpj}`);
        if (!response.ok) {
            if (response.status === 404) {
                throw new Error('CNPJ não encontrado na base de dados da Receita Federal.');
            }
            throw new Error(`Erro ao consultar API alternativa (Código ${response.status}).`);
        }
        return await response.json();
    }

    // Populate UI Cards
    function populateData(data) {
        // Normalize fields between BrasilAPI and MinhaReceita if necessary
        const razao = data.razao_social || 'Não informado';
        const fantasia = data.nome_fantasia || 'Não informado';
        const cnpjNum = data.cnpj || '';
        const inicioAtividade = formatDate(data.data_inicio_atividade) || 'Não informado';
        const natureza = data.natureza_juridica ? `${data.natureza_juridica} - ${data.descricao_natureza_juridica || ''}` : 'Não informado';
        const porte = data.porte || 'Não informado';
        const capital = formatCurrency(data.capital_social);
        const situacao = data.descricao_situacao_cadastral || data.situacao_cadastral || 'Não informado';

        // 1. Identificação
        document.getElementById('resRazaoSocial').textContent = razao;
        document.getElementById('resNomeFantasia').textContent = fantasia;
        document.getElementById('resCnpjFormatted').textContent = formatCnpj(cnpjNum);
        document.getElementById('resDataInicio').textContent = inicioAtividade;
        document.getElementById('resNaturezaJuridica').textContent = natureza;
        document.getElementById('resPorte').textContent = porte;
        document.getElementById('resCapitalSocial').textContent = capital;

        // Badge Situacao
        const situacaoBadge = document.getElementById('situacaoBadge');
        situacaoBadge.textContent = situacao;
        if (situacao.toUpperCase() === 'ATIVA') {
            situacaoBadge.className = 'badge badge-ativa';
        } else {
            situacaoBadge.className = 'badge badge-outros';
        }

        // 2. Regime Tributário
        const simplesOpt = data.opcao_pelo_simples;
        const badgeSimples = document.getElementById('badgeSimples');
        if (simplesOpt === true || simplesOpt === 'S' || simplesOpt === 'SIM') {
            badgeSimples.textContent = 'SIM';
            badgeSimples.className = 'badge-mini badge-sim';
        } else {
            badgeSimples.textContent = 'NÃO';
            badgeSimples.className = 'badge-mini badge-nao';
        }
        document.getElementById('resSimplesData').textContent = formatDate(data.data_opcao_pelo_simples) || 'Não informado';
        document.getElementById('resSimplesExclusao').textContent = formatDate(data.data_exclusao_pelo_simples) || 'Não informado';

        const meiOpt = data.opcao_pelo_mei;
        const badgeMei = document.getElementById('badgeMei');
        if (meiOpt === true || meiOpt === 'S' || meiOpt === 'SIM') {
            badgeMei.textContent = 'SIM';
            badgeMei.className = 'badge-mini badge-sim';
        } else {
            badgeMei.textContent = 'NÃO';
            badgeMei.className = 'badge-mini badge-nao';
        }
        document.getElementById('resMeiData').textContent = formatDate(data.data_opcao_pelo_mei) || 'Não informado';
        document.getElementById('resMeiExclusao').textContent = formatDate(data.data_exclusao_pelo_mei) || 'Não informado';

        // 3. Endereço e Contato
        document.getElementById('resLogradouro').textContent = data.logradouro || 'Não informado';
        document.getElementById('resNumero').textContent = data.numero || 'S/N';
        document.getElementById('resComplemento').textContent = data.complemento || 'Não informado';
        document.getElementById('resBairro').textContent = data.bairro || 'Não informado';
        document.getElementById('resCep').textContent = formatCep(data.cep) || 'Não informado';
        
        const municipio = data.municipio || '';
        const uf = data.uf || '';
        document.getElementById('resMunicipioUf').textContent = municipio && uf ? `${municipio} / ${uf}` : 'Não informado';

        const tel1 = data.ddd_telefone_1 ? `(${data.ddd_telefone_1})` : '';
        const tel2 = data.ddd_telefone_2 ? ` / (${data.ddd_telefone_2})` : '';
        document.getElementById('resTelefone').textContent = (tel1 || tel2) ? `${tel1}${tel2}` : 'Não informado';
        document.getElementById('resEmail').textContent = data.email || 'Não informado';

        // 4. CNAEs
        const cnaePrincipalCode = data.cnae_fiscal || '';
        const cnaePrincipalDesc = data.cnae_fiscal_descricao || '';
        document.getElementById('resCnaePrincipal').textContent = cnaePrincipalCode ? `${formatCnae(cnaePrincipalCode)} - ${cnaePrincipalDesc}` : 'Não informado';

        const cnaesSecList = document.getElementById('resCnaesSecundarios');
        cnaesSecList.innerHTML = '';
        const secundarios = data.cnaes_secundarios || [];
        if (secundarios.length > 0) {
            secundarios.forEach(c => {
                const item = document.createElement('div');
                item.className = 'cnae-item';
                item.textContent = `${formatCnae(c.codigo)} - ${c.descricao}`;
                cnaesSecList.appendChild(item);
            });
        } else {
            cnaesSecList.innerHTML = '<span class="empty-notice" style="text-align: left; padding: 0.5rem 0;">Nenhuma atividade secundária informada.</span>';
        }

        // 5. QSA (Quadro Societário)
        const qsaList = document.getElementById('resQsaList');
        qsaList.innerHTML = '';
        const socios = data.qsa || [];
        if (socios.length > 0) {
            socios.forEach(socio => {
                const partnerCard = document.createElement('div');
                partnerCard.className = 'partner-card';
                
                const nameDiv = document.createElement('div');
                nameDiv.className = 'partner-name';
                nameDiv.innerHTML = `<i class="fa-solid fa-user-tie"></i> ${socio.nome_socio || socio.nome || 'Não informado'}`;
                partnerCard.appendChild(nameDiv);

                const roleDiv = document.createElement('div');
                roleDiv.className = 'partner-role';
                roleDiv.textContent = `Qualificação: ${socio.qualificacao_socio || socio.qualificacao || 'Não informada'}`;
                partnerCard.appendChild(roleDiv);

                if (socio.faixa_etaria) {
                    const ageDiv = document.createElement('div');
                    ageDiv.className = 'partner-age';
                    ageDiv.textContent = `Faixa Etária: ${socio.faixa_etaria}`;
                    partnerCard.appendChild(ageDiv);
                }

                if (socio.data_entrada_sociedade) {
                    const dateDiv = document.createElement('div');
                    dateDiv.className = 'partner-date';
                    dateDiv.textContent = `Entrada: ${formatDate(socio.data_entrada_sociedade)}`;
                    partnerCard.appendChild(dateDiv);
                }

                qsaList.appendChild(partnerCard);
            });
        } else {
            qsaList.innerHTML = '<div class="empty-notice">Nenhum sócio listado no QSA público (Ex: MEI ou empresa sem QSA disponível).</div>';
        }
    }

    // LocalStorage History Management
    function saveToHistory(rawCnpj, companyName) {
        let history = JSON.parse(localStorage.getItem('cnpj_history') || '[]');
        
        // Remove if already exists to avoid duplicates
        history = history.filter(item => item.cnpj !== rawCnpj);
        
        // Add to front
        history.unshift({ cnpj: rawCnpj, name: companyName });
        
        // Keep max 5
        if (history.length > 5) {
            history = history.slice(0, 5);
        }

        localStorage.setItem('cnpj_history', JSON.stringify(history));
        renderHistory();
    }

    function renderHistory() {
        const history = JSON.parse(localStorage.getItem('cnpj_history') || '[]');
        if (history.length === 0) {
            historyContainer.classList.add('hidden');
            return;
        }

        historyList.innerHTML = '';
        history.forEach(item => {
            const chip = document.createElement('button');
            chip.className = 'history-chip';
            chip.title = item.name;
            chip.textContent = formatCnpj(item.cnpj);
            chip.addEventListener('click', () => {
                cnpjInput.value = formatCnpj(item.cnpj);
                handleSearch(item.cnpj);
            });
            historyList.appendChild(chip);
        });

        historyContainer.classList.remove('hidden');
    }

    // Formatting Helpers
    function formatCnpj(value) {
        if (value === undefined || value === null) return '';
        const strVal = typeof value === 'string' ? value : String(value);
        const digits = strVal.replace(/\D/g, '');
        return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    }

    function formatCep(value) {
        if (value === undefined || value === null) return '';
        const strVal = typeof value === 'string' ? value : String(value);
        const digits = strVal.replace(/\D/g, '');
        return digits.replace(/^(\d{5})(\d{3})$/, '$1-$2');
    }

    function formatCnae(value) {
        if (value === undefined || value === null) return '';
        const strVal = typeof value === 'string' ? value : String(value);
        const digits = strVal.replace(/\D/g, '');
        return digits.replace(/^(\d{4})(\d{1})(\d{2})$/, '$1-$2/$3');
    }

    function formatDate(dateStr) {
        if (!dateStr) return null;
        // If format is YYYY-MM-DD
        if (dateStr.includes('-')) {
            const parts = dateStr.split('-');
            if (parts.length === 3) {
                return `${parts[2]}/${parts[1]}/${parts[0]}`;
            }
        }
        return dateStr;
    }

    function formatCurrency(value) {
        if (value === undefined || value === null) return 'Não informado';
        return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
    }

    // UI Feedback Helpers
    function showLoading(show) {
        if (show) {
            loadingState.classList.remove('hidden');
        } else {
            loadingState.classList.add('hidden');
        }
    }

    function showResults(show) {
        if (show) {
            resultsContainer.classList.remove('hidden');
        } else {
            resultsContainer.classList.add('hidden');
        }
    }

    function hideResults() {
        resultsContainer.classList.add('hidden');
    }

    function showError(message) {
        errorMsg.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${message}`;
        errorMsg.classList.remove('hidden');
    }

    function hideError() {
        errorMsg.classList.add('hidden');
        errorMsg.textContent = '';
    }

    function copyToClipboard(text, message) {
        navigator.clipboard.writeText(text).then(() => {
            toastMsg.textContent = message;
            toast.classList.remove('hidden');
            setTimeout(() => {
                toast.classList.add('hidden');
            }, 2500);
        }).catch(err => {
            console.error('Erro ao copiar para a área de transferência', err);
        });
    }
});
